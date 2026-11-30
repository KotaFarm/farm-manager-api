/**
 * Who is making a request. Two kinds of people use the API:
 *  - members: owners / supervisors who log in with Google (Supabase JWT)
 *  - workers: farm workers who log in on a farm phone with a PIN
 *    (no email needed; the API issues their token itself)
 */
export type Principal =
  | { kind: 'member'; userId: string; email?: string }
  | { kind: 'worker'; workerId: string; name: string };

/** The farm a request is for, the caller's role there, and who they are. */
export interface FarmContext {
  farmId: string;
  /** 'admin' | 'supervisor' for members, 'worker' for PIN logins. */
  role: string;
  principal: Principal;
}

export const WORKER_ROLE = 'worker';
