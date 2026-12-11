import type { Prisma, PrismaClient } from '@prisma/client';

/** What a deletions row points at. Never rename one: phones keep them. */
export type DeletionKind = 'sale' | 'planting' | 'harvest' | 'activity' | 'expense';

/**
 * Deletions are kept this long. A phone that last synced longer ago than
 * `FULL_SYNC_AFTER_DAYS` (below this) gets a full copy instead, so it never
 * misses a delete whose row was already pruned.
 */
export const DELETIONS_KEEP_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

type DeletionClient = Pick<PrismaClient, 'deletion'>;

/**
 * The statements that note a delete, for the same `$transaction` as the
 * delete itself: the row phones learn about, and pruning of old ones.
 */
export function noteDeletion(
  prisma: DeletionClient,
  farmId: string,
  kind: DeletionKind,
  recordId: bigint,
  now = new Date(),
): Prisma.PrismaPromise<unknown>[] {
  return [
    prisma.deletion.create({ data: { farmId, kind, recordId } }),
    prisma.deletion.deleteMany({ where: { farmId, deletedAt: { lt: new Date(now.getTime() - DELETIONS_KEEP_DAYS * DAY_MS) } } }),
  ];
}
