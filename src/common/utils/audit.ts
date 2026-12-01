import type { Principal } from '../auth/principal';

/**
 * Audit trail helpers: who added a record and who last edited it.
 * Records keep `createdBy` / `updatedBy` (a member's profile id); a worker
 * who added something is kept in `workerId`.
 */

/** Prisma select for the person behind createdBy / updatedBy. */
export const PERSON = { select: { fullName: true, email: true } } as const;

export type Person = { fullName: string | null; email: string | null } | null;

/** "Gagan Mani", else their email, else null when nobody is recorded. */
export function personLabel(p: Person): string | null {
  return p ? (p.fullName ?? p.email ?? 'Unknown') : null;
}

/** Who edits: the member's profile id (only members can edit). */
export function editor(principal: Principal): string | undefined {
  return principal.kind === 'member' ? principal.userId : undefined;
}
