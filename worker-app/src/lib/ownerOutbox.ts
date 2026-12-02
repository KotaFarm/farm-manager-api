import { useCallback, useEffect, useState } from 'react';
import { useRetryWhileOffline } from './offline';
import { discard, enqueue, listPending, ownerMark, syncOutbox, type PendingCreate } from './outbox';

/**
 * Work and harvests an owner or manager adds go through the phone's outbox
 * too (marked `owner:<farmId>`), so they are saved with no signal and sent
 * later, and one clientId per entry means a retry never makes a duplicate.
 */

/**
 * Save the entry on the phone and try to send it now. Resolves to an error
 * message only when the server refused it (the entry is then dropped so the
 * form can be fixed); with no signal it resolves to null and waits.
 */
export async function saveOwnerEntry(token: () => Promise<string>, farmId: string, entry: Omit<PendingCreate, 'by' | 'farmId' | 'queuedAt'>): Promise<string | null> {
  const by = ownerMark(farmId);
  await enqueue({ ...entry, by, farmId, queuedAt: new Date().toISOString() } as PendingCreate);
  await sendOwnerEntries(token, farmId);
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

/**
 * How many entries this owner saved that still wait for signal. Sends them
 * when the screen opens and every 20 s while any wait.
 */
export function useOwnerWaiting(token: () => Promise<string>, farmId: string | undefined): number {
  const [waiting, setWaiting] = useState(0);
  const send = useCallback(async () => {
    // Only runs while something waits, which needs a farm.
    setWaiting(await sendOwnerEntries(token, farmId as string));
  }, [token, farmId]);
  useEffect(() => {
    void (async () => {
      if (farmId) setWaiting(await sendOwnerEntries(token, farmId));
    })();
  }, [token, farmId]);
  useRetryWhileOffline(waiting > 0, send);
  return waiting;
}
