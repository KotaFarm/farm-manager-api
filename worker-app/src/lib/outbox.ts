import { ApiError, PhotoMissingError, api, uploadPhoto } from './api';
import { queueOriginals, sendOriginals } from './driveOriginals';
import { isAudio, isPdf, isVideo } from './media';
import { forgetPhoto } from './photoFiles';
import { PREVIEW_ONLY, previewing } from './preview';
import { KEYS, load, save } from './storage';
import type { CreateActivityPayload, CreateHarvestPayload, HarvestFix, TaskDonePayload } from './types';
import { forgetUploads, noteSent, outboxChanged, setPhotoUpload } from './uploadStatus';
import { trackAction } from './usage';

/**
 * Work entries and harvests are saved on the phone first, then sent when
 * there's signal. Each has a clientId, so sending it twice never creates a
 * duplicate.
 */

export interface PendingPhoto {
  uri: string;
  /** image/… for a photo; video/… for a short video, audio/… for a voice note: they ride along the same way (lib/media.ts). */
  mimeType: string;
  /** Set once uploaded, so a retry doesn't upload it again. */
  uploadedUrl?: string;
  /** Shown with the photo, e.g. the field of a photo update. */
  caption?: string;
  /** When it was taken (ISO with zone) and where; sent with it (src/lib/photoMeta.ts). */
  takenAt?: string;
  latitude?: number;
  longitude?: number;
  /**
   * The full-size original, kept on the phone when the photo was shrunk:
   * once the entry is saved it goes to the farm's Google Drive
   * (lib/driveOriginals.ts), then it is deleted.
   */
  original?: string;
  originalType?: string;
}

interface PendingBase {
  photos: PendingPhoto[];
  queuedAt: string;
  /** Why the last send failed. */
  lastError?: string;
  /** The server refused it (not a signal problem): retrying won't help. */
  stuck?: boolean;
  /**
   * The worker who saved it. On a shared phone it is sent only with that
   * worker's login, never someone else's. Entries saved before this existed
   * have none and go with whoever is logged in.
   */
  by?: string;
  /**
   * Set on entries an owner or manager saved (`by` is then `owner:<farmId>`):
   * sent to this farm with their Google sign-in. Workers' entries have none.
   */
  farmId?: string;
}

/** The outbox `by` mark for an owner or manager adding to a farm. */
export const ownerMark = (farmId: string) => `owner:${farmId}`;

/** A work entry. Entries saved before harvests existed have no `kind`. */
export interface PendingWork extends PendingBase {
  kind?: 'activity';
  payload: CreateActivityPayload;
  /** Shown while waiting, e.g. "Weeding · Okra Field". Entries saved before this existed have none. */
  label?: string;
}

export interface PendingHarvest extends PendingBase {
  kind: 'harvest';
  payload: CreateHarvestPayload;
  /** Shown while waiting, e.g. "Okra · 2.5 kg". */
  label: string;
}

/**
 * A fix to an entry already on the server (a worker's own, within 24
 * hours; any for Owners and Managers): delete a work entry or harvest, or
 * change a harvest's kg, grade or note and add photos to it (`photos`).
 * Queued like everything else, so it works without signal.
 */
export interface PendingChange extends PendingBase {
  kind: 'delete-work' | 'delete-harvest' | 'fix-harvest';
  /** The server id of the entry. */
  id: string;
  payload: { clientId: string } & HarvestFix;
}

/**
 * A Manager (or Owner) marking a task done, with the day, a note and photos.
 * Saved on the phone first like everything else; sent by its own call.
 */
export interface PendingTaskDone extends PendingBase {
  kind: 'task-done';
  /** The server id of the task. */
  id: string;
  payload: TaskDonePayload;
  /** The task's title, shown while waiting. */
  label: string;
}

export type PendingCreate = PendingWork | PendingHarvest;
export type PendingEntry = PendingCreate | PendingChange | PendingTaskDone;

/** True for a fix or delete of a sent entry (not a new entry). */
export function isChange(e: PendingEntry): e is PendingChange {
  return e.kind === 'delete-work' || e.kind === 'delete-harvest' || e.kind === 'fix-harvest';
}

export interface SyncResult {
  sent: number;
  remaining: number;
  /** The worker's login expired — they must log in again to send. */
  needsLogin: boolean;
  error?: string;
}

/** Entries this worker may send (theirs and old unmarked ones). */
function mine(entry: PendingEntry, by?: string): boolean {
  return !by || !entry.by || entry.by === by;
}

/** Everything waiting, or only what `by` (a worker id) may see and send. */
export async function listPending(by?: string): Promise<PendingEntry[]> {
  const all = (await load<PendingEntry[]>(KEYS.outbox)) ?? [];
  return all.filter((e) => mine(e, by));
}

/**
 * Every change to the saved outbox goes through here, one at a time: a
 * send now saves each photo's address as soon as it is uploaded, while a
 * form may be adding an entry, and two read-then-write steps interleaved
 * would lose one of them.
 */
let writing: Promise<unknown> = Promise.resolve();
function changeOutbox(change: (all: PendingEntry[]) => PendingEntry[]): Promise<void> {
  const run = writing.then(async () => {
    await save(KEYS.outbox, change(await listPending()));
    outboxChanged();
  });
  writing = run.catch(() => undefined);
  return run;
}

export async function enqueue(entry: PendingEntry): Promise<void> {
  // "View as" preview: nothing is saved, not even on the phone.
  if (previewing()) throw new ApiError(PREVIEW_ONLY, 403);
  await changeOutbox((all) => [...all, entry]);
  trackAction(entryAction(entry));
}

/** The app-use action name for an entry: `save:work`, `save:photo` (no lines), `save:harvest`, `edit:harvest`, `delete:work`… */
export function entryAction(entry: PendingEntry): string {
  switch (entry.kind) {
    case 'harvest':
      return 'save:harvest';
    case 'fix-harvest':
      return 'edit:harvest';
    case 'delete-harvest':
      return 'delete:harvest';
    case 'delete-work':
      return 'delete:work';
    case 'task-done':
      return 'done:task';
    default:
      return entry.payload.lines.length ? 'save:work' : 'save:photo';
  }
}

/**
 * Entries dropped while a send may be running: the run must neither send
 * them nor put them back when it saves what is left (a deleted waiting
 * entry used to come back, or reach the server without its photo).
 */
const dropped = new Set<string>();

/** Drop an entry the server will never accept (e.g. its zone was deleted). */
export async function discard(clientId: string): Promise<void> {
  if (previewing()) return; // a preview never drops what waits on this phone
  if (running) dropped.add(clientId);
  let gone: PendingPhoto[] = [];
  await changeOutbox((all) => {
    gone = all.find((e) => e.payload.clientId === clientId)?.photos ?? [];
    return all.filter((e) => e.payload.clientId !== clientId);
  });
  await forgetPhotos(gone);
}

/** Delete the phone's copies of photos that are no longer needed (originals too). */
export async function forgetPhotos(photos: PendingPhoto[]): Promise<void> {
  await Promise.all(photos.flatMap((p) => [forgetPhoto(p.uri), ...(p.original ? [forgetPhoto(p.original)] : [])]));
}

/**
 * The entry with these photos is saved: delete the shrunk copies and put
 * the originals in line for Google Drive (lib/driveOriginals.ts).
 */
export async function photosSaved(photos: PendingPhoto[], farmId?: string): Promise<void> {
  await queueOriginals(photos, farmId);
  // A video is its own original: once sent it stays on the phone until it is in Drive.
  await Promise.all(photos.filter((p) => p.original !== p.uri || !p.uploadedUrl).map((p) => forgetPhoto(p.uri)));
}

let running: Promise<SyncResult> | null = null;

/**
 * Send everything waiting, or with `by` only that worker's entries (others
 * wait for their own login). Concurrent calls share one run.
 */
export function syncOutbox(token: string, by?: string): Promise<SyncResult> {
  // "View as" preview: what waits on this phone stays for its real login.
  if (previewing()) return Promise.resolve({ sent: 0, remaining: 0, needsLogin: false });
  running ??= runSync(token, by).finally(() => {
    running = null;
  });
  return running;
}

async function runSync(token: string, by?: string): Promise<SyncResult> {
  const queue = await listPending();
  const keep: PendingEntry[] = [];
  let sent = 0;
  let stop = false;
  let needsLogin = false;
  let error: string | undefined;

  for (const entry of queue) {
    if (!mine(entry, by)) {
      keep.push(entry); // someone else's: sent with their login, not this one
      continue;
    }
    if (dropped.has(entry.payload.clientId)) continue; // discarded since this run began
    if (stop) {
      keep.push(entry);
      continue;
    }
    try {
      if (isChange(entry)) await sendChange(token, entry);
      else if (entry.kind === 'task-done') await sendTaskDone(token, entry);
      else {
        const photos = await uploadPhotos(token, entry.photos, entry.farmId, entry.payload.clientId);
        const withPhotos = photos.length ? { photos } : {};
        if (entry.kind === 'harvest') await api.createHarvest(token, { ...entry.payload, ...withPhotos }, entry.farmId);
        else await api.createActivity(token, { ...entry.payload, ...withPhotos }, entry.farmId);
        await photosSaved(entry.photos, entry.farmId);
      }
      sent += 1;
      forgetUploads(entry.photos.map((p) => p.uri));
      if (entry.photos.length) noteSent({ clientId: entry.payload.clientId, by: entry.by, label: sentLabel(entry), photos: entry.photos.length });
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
      if (err.status === 401) needsLogin = true;
      // Offline / server trouble / logged out / app too old: stop and try again later.
      // Anything else is this entry's problem: keep it and move on.
      const temporary = err.keepQueued;
      if (temporary) stop = true;
      error = err.message;
      keep.push({ ...entry, lastError: err.message, stuck: !temporary });
    }
  }

  // Entries added while we were sending must not be lost, and ones discarded meanwhile must not come back.
  const seen = new Set(queue.map((e) => e.payload.clientId));
  let added: PendingEntry[] = [];
  const kept = keep.filter((e) => !dropped.has(e.payload.clientId));
  await changeOutbox((all) => {
    added = all.filter((e) => !seen.has(e.payload.clientId) && !dropped.has(e.payload.clientId));
    return [...kept, ...added];
  });
  dropped.clear();
  // Full-size originals go last, in the background, once the entries are in.
  if (!stop && !needsLogin) void sendOriginals(token);

  return { sent, remaining: kept.filter((e) => mine(e, by)).length + added.filter((e) => mine(e, by)).length, needsLogin, error };
}

/** Send one fix. Deleting something already gone counts as done. */
async function sendChange(token: string, entry: PendingChange): Promise<void> {
  try {
    if (entry.kind === 'fix-harvest') {
      const { clientId: _clientId, ...fix } = entry.payload;
      // Uploaded once (each photo keeps its URL); the API adds a photo the harvest already has only once.
      const photos = await uploadPhotos(token, entry.photos, entry.farmId, entry.payload.clientId);
      await api.updateHarvest(token, entry.id, photos.length ? { ...fix, photos } : fix, entry.farmId);
      await photosSaved(entry.photos, entry.farmId);
    } else if (entry.kind === 'delete-harvest') await api.deleteHarvest(token, entry.farmId, entry.id);
    else await api.deleteActivity(token, entry.id);
  } catch (e) {
    if (entry.kind !== 'fix-harvest' && e instanceof ApiError && e.status === 404) return;
    throw e;
  }
}

/** Send a task's "done" with its photos. A task deleted meanwhile counts as done. */
async function sendTaskDone(token: string, entry: PendingTaskDone): Promise<void> {
  const photos = await uploadPhotos(token, entry.photos, entry.farmId, entry.payload.clientId);
  try {
    await api.completeTask(token, entry.farmId, entry.id, {
      doneOn: entry.payload.doneOn,
      ...(entry.payload.note ? { note: entry.payload.note } : {}),
      ...(photos.length ? { photos } : {}),
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      await forgetPhotos(entry.photos);
      return;
    }
    throw e;
  }
  await photosSaved(entry.photos, entry.farmId);
}

/** A refusal that sending the same video again can't fix (not a login, app update or rate limit). */
function videoRefused(status: number): boolean {
  return status >= 400 && status < 500 && ![401, 408, 426, 429].includes(status);
}

/** How many photos go up at once: one at a time took ~4 s a photo from California to Mumbai (Dec 2026). */
export const UPLOAD_AT_ONCE = 3;

type SentPhoto = { url: string; source: 'SUPABASE'; caption?: string; takenAt?: string; latitude?: number; longitude?: number };

/** What the "Sent ✓" note calls an entry. */
export function sentLabel(entry: PendingEntry): string {
  if (entry.kind === 'harvest' || entry.kind === 'task-done') return entry.label;
  if (isChange(entry)) return 'Harvest photos';
  return entry.label ?? (entry.payload.lines.length ? 'Work' : 'Photo update');
}

/** Save a photo's uploaded address on the waiting entry at once, so a send cut short (app closed) never uploads it again. */
function rememberUpload(clientId: string, uri: string, url: string): Promise<void> {
  return changeOutbox((all) =>
    all.map((e) => (e.payload.clientId === clientId ? { ...e, photos: e.photos.map((p) => (p.uri === uri ? { ...p, uploadedUrl: url } : p)) } : e)),
  );
}

/**
 * Upload one photo: answers what to send for it, or null to leave it out.
 * Says how it goes (lib/uploadStatus.ts) so screens can show it.
 */
async function uploadOne(token: string, photo: PendingPhoto, farmId: string | undefined, clientId: string | undefined): Promise<SentPhoto | null> {
  if (!photo.uploadedUrl) {
    try {
      setPhotoUpload(photo.uri, { state: 'sending', progress: 0 });
      // A PDF is an expense's invoice: it has its own upload (the photo one takes pictures and recordings only).
      const signed = isPdf(photo) ? await api.signExpenseFile(token, photo.mimeType, farmId) : await api.signPhotoUpload(token, photo.mimeType, farmId);
      photo.uploadedUrl = await uploadPhoto(signed, photo.uri, (progress) => setPhotoUpload(photo.uri, { state: 'sending', progress }));
      setPhotoUpload(photo.uri, { state: 'done' });
      if (clientId) await rememberUpload(clientId, photo.uri, photo.uploadedUrl);
    } catch (e) {
      // No signal, a login to renew…: it waits (no mark). A refusal: marked failed until the next try.
      setPhotoUpload(photo.uri, e instanceof ApiError && e.keepQueued ? null : { state: 'failed' });
      // 503: the server has no photo storage set up — send the work without it.
      if (e instanceof ApiError && e.status === 503) return null;
      if (e instanceof PhotoMissingError) return null;
      // A video or voice note the server or storage won't take (this month's space is used up: 403
      // VIDEO_LIMIT; too big; an older server): the entry goes without it rather than waiting for ever.
      if ((isVideo(photo) || isAudio(photo)) && e instanceof ApiError && videoRefused(e.status)) return null;
      throw e;
    }
  }
  return {
    url: photo.uploadedUrl,
    source: 'SUPABASE',
    ...(photo.caption ? { caption: photo.caption } : {}),
    ...(photo.takenAt ? { takenAt: photo.takenAt } : {}),
    ...(photo.latitude !== undefined && photo.longitude !== undefined ? { latitude: photo.latitude, longitude: photo.longitude } : {}),
  };
}

/**
 * Upload photos not sent yet, `UPLOAD_AT_ONCE` at a time (each remembers its
 * URL, so a retry skips it; with the entry's `clientId` it is also saved in
 * the outbox right away). Owners pass their farmId. A photo that is no
 * longer on the phone is left out, so the entry (and every entry waiting
 * behind it) still gets sent. The answer keeps the photos' order; the
 * first error is thrown once every started upload has finished.
 */
export async function uploadPhotos(token: string, photos: PendingPhoto[], farmId?: string, clientId?: string): Promise<SentPhoto[]> {
  const out: (SentPhoto | null)[] = new Array<SentPhoto | null>(photos.length).fill(null);
  let next = 0;
  let failure: { error: unknown } | null = null;
  async function worker(): Promise<void> {
    while (next < photos.length && !failure) {
      const i = next++;
      try {
        out[i] = await uploadOne(token, photos[i], farmId, clientId);
      } catch (e) {
        failure ??= { error: e };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(UPLOAD_AT_ONCE, photos.length) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
  return out.filter((p): p is SentPhoto => p !== null);
}
