import { useEffect } from 'react';
import type { ApiError } from './api';

/** How often an owner screen tries again while it has no signal. */
export const OFFLINE_RETRY_MS = 20_000;

/**
 * What a failed read means for the screen. No signal (or a server hiccup)
 * is not an error to show in red: the screen keeps its saved copy and says
 * "Offline, will update". Anything else is a real problem to show.
 */
export function readFailure(e: unknown): { error: string | null; offline: boolean } {
  const err = e as ApiError;
  return err.retryable ? { error: null, offline: true } : { error: err.message, offline: false };
}

/** While offline, try the read again every so often, so the screen updates on its own when signal returns. */
export function useRetryWhileOffline(offline: boolean, refresh: () => unknown, ms = OFFLINE_RETRY_MS) {
  useEffect(() => {
    if (!offline) return;
    const id = setInterval(() => void refresh(), ms);
    return () => clearInterval(id);
  }, [offline, refresh, ms]);
}
