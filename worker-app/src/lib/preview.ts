import { createContext } from 'react';
import type { Session } from './types';

/**
 * "View as": an Owner looks at the app as a Manager, Admin, Viewer or one
 * of the farm's workers, for testing. It never changes anyone's role: member
 * roles are only shown differently on this phone (the API still sees the
 * Owner), and a worker preview uses a read-only one-hour login from
 * `POST /workers/:id/preview`. While it is on, nothing is saved: every
 * change the app would send is refused here (`api.ts`, `outbox.ts`,
 * `ownerOutbox.ts`), and the API refuses changes made with a preview login.
 */
export const PREVIEW_ONLY = 'Preview only: nothing is saved while you view the app as someone else.';

let on = false;

/** True while an Owner is viewing the app as someone else. */
export function previewing(): boolean {
  return on;
}

/** Set by `OwnerProvider` when a preview starts or ends. */
export function setPreviewing(value: boolean): void {
  on = value;
}

/**
 * The worker login a "View as Worker" preview uses. `OwnerProvider` provides
 * it and `useSession` returns it in place of the phone's own worker login,
 * so the worker screens show that worker's day. `end` leaves the preview.
 */
export const PreviewSessionContext = createContext<{ session: Session; end: () => void } | null>(null);
