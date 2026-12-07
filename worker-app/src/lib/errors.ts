import { SENTRY_DSN } from './config';

/**
 * Crash and error reporting (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is
 * set. Sentry is loaded with import() after start-up so it never slows
 * opening the app; errors that happen before it has loaded are kept and
 * sent once it has. Nothing typed into the app (PINs, notes) is attached.
 */
type SentryLike = { init: (o: object) => void; captureException: (e: unknown) => void };

let sentry: Promise<SentryLike | null> | null = null;

/**
 * Every way a browser or phone says "the request never got an answer":
 * Chrome "Failed to fetch", Safari "Load failed" / "The network connection
 * was lost.", Firefox "NetworkError when attempting to fetch resource.",
 * React Native "Network request failed", and aborted calls. These come from
 * a phone going offline, to sleep or to the background, never from a bug,
 * so they never go to Sentry (Dec 2026: Sentry KOVANA-APP-3..7, one issue per
 * wording and path). A server that is up but refuses the app (CORS) is still
 * reported, as `Unreachable: …` by `request()` in `api.ts`, after it has
 * checked the server answers; the API reports its own 5xx and Uptime
 * watches it from outside.
 */
const NETWORK_WORDS =
  /failed to fetch|load failed|networkerror|network error|network request failed|network connection was lost|internet connection appears to be offline|request timed out|operation was aborted|fetch is aborted|fetch failed/i;
/** Error types that only ever mean no answer (supabase-js wraps a failed fetch in AuthRetryableFetchError). */
const NETWORK_TYPES = ['NetworkError', 'AbortError', 'TimeoutError', 'AuthRetryableFetchError'];
/** The app's own report of a server that answers but refuses it (`api.ts`): never noise. */
const CONFIRMED = /^Unreachable: /;

/** True for "the request never got an answer" (any browser's wording), the kind that isn't a bug. */
export function isNetworkNoise(type: string | undefined, value: string | undefined): boolean {
  if (type && NETWORK_TYPES.includes(type)) return true;
  if (CONFIRMED.test(value ?? '')) return false;
  return (!type || type === 'TypeError' || type === 'Error' || type === 'DOMException') && NETWORK_WORDS.test(value ?? '');
}

type SentryEvent = { exception?: { values?: { type?: string; value?: string }[] } };

/** Sentry's beforeSend: drops an event whose error is network noise (above). */
export function dropNetworkNoise<E extends SentryEvent>(event: E): E | null {
  const errors = event.exception?.values ?? [];
  return errors.length > 0 && errors.every((e) => isNetworkNoise(e.type, e.value)) ? null : event;
}

export function startErrorReporting(dsn: string = SENTRY_DSN): Promise<SentryLike | null> {
  sentry ??= dsn
    ? import('@sentry/react-native')
        .then((s) => {
          s.init({ dsn, sendDefaultPii: false, tracesSampleRate: 0, attachScreenshot: false, attachViewHierarchy: false, beforeSend: dropNetworkNoise });
          return s as SentryLike;
        })
        .catch(() => null)
    : Promise.resolve(null);
  return sentry;
}

/** Send one error (no-op when reporting is off). Never throws. */
export async function reportError(error: unknown): Promise<void> {
  const s = await startErrorReporting();
  try {
    s?.captureException(error);
  } catch {
    // Reporting must never break the app.
  }
}

/** For tests. */
export function resetErrorReporting(): void {
  sentry = null;
}
