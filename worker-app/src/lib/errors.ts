import { SENTRY_DSN } from './config';

/**
 * Crash and error reporting (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is
 * set. Sentry is loaded with import() after start-up so it never slows
 * opening the app; errors that happen before it has loaded are kept and
 * sent once it has. Nothing typed into the app (PINs, notes) is attached.
 */
type SentryLike = { init: (o: object) => void; captureException: (e: unknown) => void };

let sentry: Promise<SentryLike | null> | null = null;

export function startErrorReporting(dsn: string = SENTRY_DSN): Promise<SentryLike | null> {
  sentry ??= dsn
    ? import('@sentry/react-native')
        .then((s) => {
          s.init({ dsn, sendDefaultPii: false, tracesSampleRate: 0, attachScreenshot: false, attachViewHierarchy: false });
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
