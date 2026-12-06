import type { Permission } from './permissions';

/**
 * Who is making a request. Two kinds of people use the API:
 *  - members: Owners, Managers and Viewers who log in with Google (Supabase JWT)
 *  - workers: farm workers who log in on a farm phone with a PIN
 *    (no email needed; the API issues their token itself)
 */
export type Principal =
  | { kind: 'member'; userId: string; email?: string }
  | { kind: 'worker'; workerId: string; name: string };

/** The farm a request is for, the caller's role and permissions there, and who they are. */
export interface FarmContext {
  farmId: string;
  /** 'owner' | 'manager' | 'office' | 'viewer' for members, 'worker' for PIN logins. */
  role: string;
  /** What the caller may do here (see common/auth/permissions.ts). */
  permissions: Permission[];
  principal: Principal;
  /**
   * True for an Owner's "View as" preview login, of a worker or of one
   * member such as a Manager (read-only). Present
   * only then. Anything that counts usage must skip these requests: they
   * are the Owner looking, not the worker using the app.
   */
  preview?: true;
}

export { WORKER as WORKER_ROLE } from './permissions';
