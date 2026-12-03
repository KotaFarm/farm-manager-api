import * as Sentry from '@sentry/node';

/**
 * Error reporting (Sentry). Off unless SENTRY_DSN is set. Only server
 * errors (5xx) are sent, without request bodies, headers, cookies or IPs:
 * bodies can hold PINs and Google tokens.
 *
 * Vercel previews never report: API previews have no database and are
 * expected to crash at startup, which only filled the live Sentry with noise.
 */
let enabled = false;

export function startErrorReporting(env: NodeJS.ProcessEnv = process.env): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || env.VERCEL_ENV === 'preview') return false;
  Sentry.init({
    dsn,
    environment: env.VERCEL_ENV || env.NODE_ENV || 'development',
    release: env.VERCEL_GIT_COMMIT_SHA,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: scrub,
  });
  enabled = true;
  return true;
}

/** Drop anything from the request that could be private. */
export function scrub<E extends { request?: { data?: unknown; headers?: unknown; cookies?: unknown; query_string?: unknown } }>(event: E): E {
  if (event.request) {
    delete event.request.data;
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.query_string;
  }
  return event;
}

/**
 * Send one error and wait briefly for it to leave: on Vercel the function
 * may be frozen right after the answer is sent.
 */
export async function reportError(error: unknown): Promise<void> {
  if (!enabled) return;
  Sentry.captureException(error);
  await Sentry.flush(2000);
}

/** For tests. */
export function stopErrorReporting(): void {
  enabled = false;
}
