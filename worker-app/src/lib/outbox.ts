import { ApiError, api, uploadPhoto } from './api';
import { KEYS, load, save } from './storage';
import type { CreateActivityPayload, CreateHarvestPayload } from './types';

/**
 * Work entries and harvests are saved on the phone first, then sent when
 * there's signal. Each has a clientId, so sending it twice never creates a
 * duplicate.
 */

export interface PendingPhoto {
  uri: string;
  mimeType: string;
  /** Set once uploaded, so a retry doesn't upload it again. */
  uploadedUrl?: string;
}

interface PendingBase {
  photos: PendingPhoto[];
  queuedAt: string;
  /** Why the last send failed. */
  lastError?: string;
  /** The server refused it (not a signal problem): retrying won't help. */
  stuck?: boolean;
}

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

export type PendingEntry = PendingWork | PendingHarvest;

export interface SyncResult {
  sent: number;
  remaining: number;
  /** The worker's login expired — they must log in again to send. */
  needsLogin: boolean;
  error?: string;
}

export async function listPending(): Promise<PendingEntry[]> {
  return (await load<PendingEntry[]>(KEYS.outbox)) ?? [];
}

export async function enqueue(entry: PendingEntry): Promise<void> {
  await save(KEYS.outbox, [...(await listPending()), entry]);
}

/** Drop an entry the server will never accept (e.g. its zone was deleted). */
export async function discard(clientId: string): Promise<void> {
  const all = await listPending();
  await save(KEYS.outbox, all.filter((e) => e.payload.clientId !== clientId));
}

let running: Promise<SyncResult> | null = null;

/** Send everything waiting. Concurrent calls share one run. */
export function syncOutbox(token: string): Promise<SyncResult> {
  running ??= runSync(token).finally(() => {
    running = null;
  });
  return running;
}

async function runSync(token: string): Promise<SyncResult> {
  const queue = await listPending();
  const keep: PendingEntry[] = [];
  let sent = 0;
  let stop = false;
  let needsLogin = false;
  let error: string | undefined;

  for (const entry of queue) {
    if (stop) {
      keep.push(entry);
      continue;
    }
    try {
      const photos = await uploadPhotos(token, entry.photos);
      const withPhotos = photos.length ? { photos } : {};
      if (entry.kind === 'harvest') await api.createHarvest(token, { ...entry.payload, ...withPhotos });
      else await api.createActivity(token, { ...entry.payload, ...withPhotos });
      sent += 1;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
      if (err.status === 401) needsLogin = true;
      // Offline / server trouble / logged out: stop and try again later.
      // Anything else is this entry's problem: keep it and move on.
      const temporary = err.status === 401 || err.retryable;
      if (temporary) stop = true;
      error = err.message;
      keep.push({ ...entry, lastError: err.message, stuck: !temporary });
    }
  }

  // Entries added while we were sending must not be lost.
  const seen = new Set(queue.map((e) => e.payload.clientId));
  const added = (await listPending()).filter((e) => !seen.has(e.payload.clientId));
  await save(KEYS.outbox, [...keep, ...added]);

  return { sent, remaining: keep.length + added.length, needsLogin, error };
}

/**
 * Upload photos not sent yet (each remembers its URL, so a retry skips it).
 * Owners pass their farmId.
 */
export async function uploadPhotos(token: string, photos: PendingPhoto[], farmId?: string) {
  const out: { url: string; source: 'SUPABASE' }[] = [];
  for (const photo of photos) {
    if (!photo.uploadedUrl) {
      try {
        const signed = await api.signPhotoUpload(token, photo.mimeType, farmId);
        photo.uploadedUrl = await uploadPhoto(signed, photo.uri);
      } catch (e) {
        // 503: the server has no photo storage set up — send the work without it.
        if (e instanceof ApiError && e.status === 503) continue;
        throw e;
      }
    }
    out.push({ url: photo.uploadedUrl, source: 'SUPABASE' });
  }
  return out;
}
