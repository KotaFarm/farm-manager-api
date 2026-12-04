import { ForbiddenException } from '@nestjs/common';
import type { Principal } from './principal';
import { coded } from '../http/api-error';

/** How long after saving a worker may still fix or delete their own entry. */
export const WORKER_FIX_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Members with Field write may fix any entry. A worker (PIN login) may fix
 * or delete only an entry they saved themselves, for 24 hours after saving,
 * so a wrong kg or hours can be put right the same day.
 */
export function assertMayChange(principal: Principal, row: { workerId: string | null; createdAt: Date }, now = new Date()): void {
  if (principal.kind === 'member') return;
  const own = row.workerId === principal.workerId;
  const recent = now.getTime() - row.createdAt.getTime() <= WORKER_FIX_WINDOW_MS;
  if (!own || !recent) {
    throw coded(ForbiddenException, 'NOT_YOURS', 'You can change only your own entries, for 24 hours after saving');
  }
}
