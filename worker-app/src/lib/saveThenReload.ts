import type { ApiError } from './api';

/**
 * Owner screens that change something on the server, then reload their list.
 * Resolves to the change's own error message, or null when it saved. A reload
 * that fails afterwards is not the change failing (Dec 2026: a worker made a
 * Manager showed "No internet" and the owner tapped again): `stale` is called
 * instead, so the screen can say its list is out of date and retry it.
 */
export async function saveThenReload(
  token: () => Promise<string>,
  action: (t: string) => Promise<unknown>,
  reload: (t: string) => Promise<unknown>,
  stale: () => void,
): Promise<string | null> {
  let t: string;
  try {
    t = await token();
    await action(t);
  } catch (e) {
    return (e as ApiError).message;
  }
  try {
    await reload(t);
  } catch {
    stale();
  }
  return null;
}
