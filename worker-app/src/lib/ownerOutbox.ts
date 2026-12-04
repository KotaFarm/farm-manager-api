import { useCallback, useEffect, useState } from 'react';
import { useRetryWhileOffline } from './offline';
import { discard, enqueue, listPending, ownerMark, syncOutbox, type PendingChange, type PendingEntry } from './outbox';
import { PREVIEW_ONLY, previewing } from './preview';
import type { HarvestFix } from './types';

/**
 * Work and harvests an owner or manager adds (and harvests they fix or delete) go
 * through the phone's outbox too (marked `owner:<farmId>`), so they are
 * saved with no signal and sent later, and one clientId per entry means a
 * retry never makes a duplicate.
 */

/**
 * How long a form waits for the server before it closes anyway. Saving is
 * done the moment the entry is on the phone; this short wait only lets a
 * quick refusal ("unknown crop") come back to the form. On weak signal the
 * entry keeps sending in the background.
 */
export const OWNER_SEND_WAIT_MS = 1500;

/** An outbox entry before the owner marks are added (Omit spread over each kind). */
type NewOwnerEntry = PendingEntry extends infer E ? (E extends PendingEntry ? Omit<E, 'by' | 'farmId' | 'queuedAt'> : never) : never;

/**
 * Save the entry on the phone and try to send it now. Resolves to an error
 * message only when the server refused it at once (the entry is then dropped
 * so the form can be fixed). With no or slow signal it resolves to null
 * within `OWNER_SEND_WAIT_MS` and the entry waits / keeps sending.
 */
export async function saveOwnerEntry(token: () => Promise<string>, farmId: string, entry: NewOwnerEntry): Promise<string | null> {
  if (previewing()) return PREVIEW_ONLY;
  const by = ownerMark(farmId);
  await enqueue({ ...entry, by, farmId, queuedAt: new Date().toISOString() } as PendingEntry);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answered = await Promise.race([
    sendOwnerEntries(token, farmId).then(() => true),
    new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), OWNER_SEND_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (!answered) return null;
  const mine = (await listPending(by)).find((e) => e.payload.clientId === entry.payload.clientId);
  if (mine?.stuck) {
    await discard(entry.payload.clientId);
    return mine.lastError as string;
  }
  return null;
}

/** Send this farm's waiting owner entries. Resolves to how many still wait. */
export async function sendOwnerEntries(token: () => Promise<string>, farmId: string): Promise<number> {
  const by = ownerMark(farmId);
  if (!(await listPending(by)).length) return 0;
  try {
    return (await syncOutbox(await token(), by)).remaining;
  } catch {
    // No signal to refresh the sign-in: try again later.
    return (await listPending(by)).length;
  }
}

/** Ids of harvests this owner deleted that the server hasn't heard about yet: hide them from lists. */
export async function pendingHarvestDeletes(farmId: string): Promise<Set<string>> {
  const waiting = await listPending(ownerMark(farmId));
  return new Set(waiting.filter((e): e is PendingChange => e.kind === 'delete-harvest').map((e) => e.id));
}

/** Harvest fixes this owner saved that the server hasn't heard about yet, by harvest id (later fixes win). */
export async function pendingHarvestFixes(farmId: string): Promise<Map<string, HarvestFix>> {
  const waiting = await listPending(ownerMark(farmId));
  const fixes = new Map<string, HarvestFix>();
  for (const e of waiting) {
    if (e.kind !== 'fix-harvest') continue;
    const { clientId: _clientId, ...fix } = (e as PendingChange).payload;
    fixes.set((e as PendingChange).id, { ...fixes.get((e as PendingChange).id), ...fix });
  }
  return fixes;
}

export interface OwnerWaiting {
  /** Entries saved on this phone that wait for signal. */
  waiting: number;
  /** Entries the server refused after the form had closed, with the first reason. */
  refused: number;
  reason: string | null;
  /** Remove the refused entries from the phone. */
  dropRefused: () => Promise<void>;
}

/**
 * What this owner saved that is not on the server yet. Sends it when the
 * screen opens and every 20 s while anything waits.
 */
export function useOwnerWaiting(token: () => Promise<string>, farmId: string | undefined): OwnerWaiting {
  const [list, setList] = useState<PendingEntry[]>([]);
  const send = useCallback(async () => {
    if (!farmId) return;
    await sendOwnerEntries(token, farmId);
    setList(await listPending(ownerMark(farmId)));
  }, [token, farmId]);
  useEffect(() => {
    void (async () => {
      await send();
    })();
  }, [send]);
  const refused = list.filter((e) => e.stuck);
  const waiting = list.length - refused.length;
  useRetryWhileOffline(waiting > 0, send);
  const dropRefused = useCallback(async () => {
    for (const e of refused) await discard(e.payload.clientId);
    await send();
  }, [refused, send]);
  return { waiting, refused: refused.length, reason: refused[0]?.lastError ?? null, dropRefused };
}
