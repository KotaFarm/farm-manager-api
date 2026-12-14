import { useSyncExternalStore } from 'react';

/**
 * What the phone is doing with each waiting photo, so screens can show it
 * (Gagan, Dec 2026: "when I upload photos I don't even see progress, they
 * disappear. How to know if they successfully uploaded?").
 *
 * Kept in memory only: the outbox (lib/outbox.ts) is the record of what
 * waits, and a photo that already has its `uploadedUrl` is uploaded. This
 * adds what the outbox can't say: which photo is going up right now and how
 * far it got, which one storage refused, and which entries just reached
 * the server. Photos are known by their phone address (`PendingPhoto.uri`).
 */

/** sending: going up now (`progress` 0–1 as the phone reports it). done: uploaded. failed: refused (not a signal problem). */
export type PhotoUpload = { state: 'sending'; progress: number } | { state: 'done' } | { state: 'failed' };

/** An entry that just reached the server, shown with a tick for a few seconds. */
export interface SentEntry {
  clientId: string;
  /** The outbox `by` mark it was saved with (worker id or `owner:<farmId>`). */
  by?: string;
  label: string;
  photos: number;
}

export interface SentNote extends SentEntry {
  /** When it was sent (ms). */
  at: number;
}

/** How long "Sent ✓" stays on screen after an entry with photos reaches the server. */
export const SENT_SHOW_MS = 12_000;

const photos = new Map<string, PhotoUpload>();
let sent: SentNote[] = [];
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version += 1;
  for (const l of listeners) l();
}

/** Set (or with null clear) what a photo is doing. */
export function setPhotoUpload(uri: string, status: PhotoUpload | null): void {
  if (status) photos.set(uri, status);
  else photos.delete(uri);
  changed();
}

/** The entry these photos rode on is on the server: nothing more to show for them. */
export function forgetUploads(uris: string[]): void {
  for (const u of uris) photos.delete(u);
  changed();
}

export function photoUpload(uri: string): PhotoUpload | undefined {
  return photos.get(uri);
}

/** An entry with photos reached the server. */
export function noteSent(note: SentEntry, now = Date.now()): void {
  sent = [...sent.filter((s) => now - s.at < SENT_SHOW_MS), { ...note, at: now }];
  changed();
}

/** Entries sent in the last `SENT_SHOW_MS`, for this `by` mark (all when left out). */
export function recentlySent(by?: string, now = Date.now()): SentNote[] {
  return sent.filter((s) => now - s.at < SENT_SHOW_MS && (by === undefined || s.by === by));
}

/** The outbox was saved: screens showing what waits read it again. */
export function outboxChanged(): void {
  changed();
}

/** Forget everything (tests). */
export function resetUploads(): void {
  photos.clear();
  sent = [];
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => version;

/** Re-render on any upload news. Answers a number that changes each time. */
export function useUploadNews(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
