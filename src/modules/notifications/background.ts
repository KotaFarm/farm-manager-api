import { waitUntil } from '@vercel/functions';
import { reportError } from '../../common/monitoring/errors';

/**
 * Run work after the answer is sent, so nobody waits for it (a notification
 * must never slow down saving a harvest). On Vercel, waitUntil keeps the
 * function alive until it is done; elsewhere it just runs. Errors are
 * reported, never thrown.
 */
export function runLater(work: () => Promise<unknown>): void {
  const done = work().catch((e: unknown) => reportError(e));
  waitUntil(done);
}
