import { BadRequestException, ConflictException } from '@nestjs/common';
import { coded } from './api-error';
import { isRecordNotFound } from '../utils/prisma-errors';

/**
 * Edit conflicts. Records phones edit offline (work entries, harvests,
 * sales, customers, plantings, trees) carry a `version` that goes up by 1
 * on every change. A PATCH sent with `If-Match: <version>` is applied only
 * if the row still has that version (one `UPDATE … WHERE id AND version`,
 * so two servers can't both win); otherwise 409 `EDIT_CONFLICT` and nothing
 * changes. Without the header the edit applies as before (last write wins).
 */
export const EDIT_CONFLICT_MESSAGE = 'Someone changed this since you opened it. Check the latest and make your change again.';

/** `3`, `"3"` or `W/"3"` → 3; no header → undefined; anything else → 400. */
export function parseIfMatch(header: string | undefined): number | undefined {
  if (header === undefined || header === '') return undefined;
  const m = /^(?:W\/)?(?:"(\d{1,9})"|(\d{1,9}))$/.exec(header.trim());
  if (!m) throw new BadRequestException('If-Match must be the version you last saw, e.g. If-Match: 3');
  return Number(m[1] ?? m[2]);
}

/** The Prisma `where` for an update: the id, plus the version when one was given. */
export function versionedWhere(id: bigint, expected: number | undefined) {
  return expected === undefined ? { id } : { id, version: expected };
}

/** Runs the update; a version that moved (no row matched) becomes 409 EDIT_CONFLICT. */
export async function updateOrConflict<T>(expected: number | undefined, update: () => Promise<T>): Promise<T> {
  try {
    return await update();
  } catch (e) {
    if (expected !== undefined && isRecordNotFound(e)) throw coded(ConflictException, 'EDIT_CONFLICT', EDIT_CONFLICT_MESSAGE);
    throw e;
  }
}

/** OpenAPI description of the header, for `@ApiHeader(IF_MATCH_HEADER)`. */
export const IF_MATCH_HEADER = {
  name: 'If-Match',
  required: false,
  description: 'The `version` you last saw. If the record changed since, nothing is saved and the answer is 409 EDIT_CONFLICT.',
};
