import { ApiError, api, sendToDrive } from './api';
import { forgetPhoto, readPhoto } from './photoFiles';
import { previewing } from './preview';
import { KEYS, load, save } from './storage';

/**
 * Full-size originals to Google Drive (Gagan, Dec 2026: keep every farm
 * photo at full size in the farm's Drive, from whichever phone took it).
 * The app uploads a shrunk copy (fast on weak signal) and keeps the
 * original on the phone. Once the entry is saved on the server, the
 * original waits here and goes to Drive in the background, after the
 * outbox has sent everything else, one at a time: the API gives a one-file
 * ticket (`POST /v1/uploads/drive-original`), the phone posts the file to
 * the farm's Drive script with it. A photo is dropped from the phone once
 * it's in Drive, after `MAX_TRIES` refusals, after `KEEP_DAYS`, or when
 * more than `MAX_WAITING` wait (the oldest first): the nightly server copy
 * then puts the app-size photo in Drive instead.
 */
export interface DriveOriginal {
  /** The original on the phone (photoFiles). */
  uri: string;
  type: string;
  /** The saved photo's address (its entry's photo), which the ticket is for. */
  url: string;
  /** Owners' farm (X-Farm-Id); workers' logins have one farm. */
  farmId?: string;
  /** When it started waiting (ms). */
  since: number;
  tries: number;
}

export const KEEP_DAYS = 14;
export const MAX_TRIES = 5;
export const MAX_WAITING = 60;
/** Bigger files aren't sent (Drive script limit with room for base64). */
export const MAX_BYTES = 18 * 1024 * 1024;

const forget = (items: DriveOriginal[]) => Promise.all(items.map((x) => forgetPhoto(x.uri)));

async function waiting(): Promise<DriveOriginal[]> {
  return (await load<DriveOriginal[]>(KEYS.driveOriginals)) ?? [];
}

/** Put saved photos' originals in line for Drive (photos without one are skipped). */
export async function queueOriginals(photos: { original?: string; originalType?: string; uploadedUrl?: string }[], farmId?: string, now = Date.now()): Promise<void> {
  const added: DriveOriginal[] = photos
    .filter((p) => p.original && p.uploadedUrl)
    .map((p) => ({ uri: p.original!, type: p.originalType ?? 'image/jpeg', url: p.uploadedUrl!, ...(farmId ? { farmId } : {}), since: now, tries: 0 }));
  if (!added.length) return;
  const all = [...(await waiting()), ...added];
  const over = all.length - MAX_WAITING;
  if (over > 0) await forget(all.slice(0, over));
  await save(KEYS.driveOriginals, all.slice(Math.max(0, over)));
}

let running: Promise<number> | null = null;

/** Send waiting originals to Drive; how many went. Concurrent calls share one run; never throws. */
export function sendOriginals(token: string, now = Date.now()): Promise<number> {
  if (previewing()) return Promise.resolve(0);
  running ??= run(token, now)
    .catch(() => 0)
    .finally(() => {
      running = null;
    });
  return running;
}

async function run(token: string, now: number): Promise<number> {
  const queue = await waiting();
  const keep: DriveOriginal[] = [];
  const drop: DriveOriginal[] = [];
  let sent = 0;
  let stop = false;
  for (const item of queue) {
    if (stop) keep.push(item);
    else if (now - item.since > KEEP_DAYS * 86_400_000 || item.tries >= MAX_TRIES) drop.push(item);
    else {
      try {
        const blob = await readPhoto(item.uri).catch(() => null);
        if (!blob || blob.size > MAX_BYTES) {
          drop.push(item);
          continue;
        }
        const ticket = await api.driveTicket(token, item.url, item.type, item.farmId);
        await sendToDrive(ticket, blob, item.type);
        drop.push(item);
        sent += 1;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 404) drop.push(item); // the photo (or its entry) was deleted
        else if (status === 0 || status === 401 || status === 503 || status >= 500) {
          // No signal, a login to renew, or Drive not set up yet: try them all later.
          stop = true;
          keep.push(item);
        } else keep.push({ ...item, tries: item.tries + 1 });
      }
    }
  }
  await forget(drop);
  // Originals added while this ran must not be lost.
  const seen = new Set(queue.map((x) => x.uri));
  const added = (await waiting()).filter((x) => !seen.has(x.uri));
  await save(KEYS.driveOriginals, [...keep, ...added]);
  return sent;
}
