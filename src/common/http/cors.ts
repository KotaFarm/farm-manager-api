/**
 * Which web pages may call the API from a browser. CORS_ORIGIN (comma-
 * separated) wins. Without it, production allows only the worker app's own
 * address (and other kovana-farm-app*.vercel.app copies, e.g. staging);
 * local development allows any page. Phone apps send no Origin, so this
 * never affects them. Every call still needs a login.
 */
export const APP_ORIGIN = /^https:\/\/kovana-farm-app(-[a-z0-9-]+)?\.vercel\.app$/;

export function corsOrigin(env: NodeJS.ProcessEnv = process.env): true | (string | RegExp)[] {
  const listed = env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean);
  if (listed?.length) return listed;
  return isProduction(env) ? [APP_ORIGIN] : true;
}

/** Running as a deployed API (Vercel production, or NODE_ENV=production). */
export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production';
}

/** The public read-only API: any website may read it from a browser. */
export const PUBLIC_PATH = /^\/v1\/public(\/|\?|$)/;

/**
 * Every method the app's endpoints use. @fastify/cors answers a preflight
 * with only GET, HEAD and POST unless told otherwise, and Nest's own
 * defaults don't apply to a per-request `delegator`: from Dec 2 to Dec 6
 * 2026 browsers refused every PATCH, PUT and DELETE from the web app, which
 * the app could only report as "No internet connection" (Gagan changing a
 * worker's role). Phone apps send no preflight, so only the web app broke.
 */
export const APP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** A day: browsers skip the preflight round trip for that long (Chrome caps it at 2 hours). */
const PREFLIGHT_MAX_AGE = 86400;

/**
 * CORS settings for one request. `/v1/public/...` is open to every origin
 * (no cookies or tokens, GET only); everything else follows `corsOrigin`.
 */
export function corsOptionsFor(url: string | undefined, env: NodeJS.ProcessEnv = process.env) {
  if (url && PUBLIC_PATH.test(url)) {
    return { origin: '*', methods: ['GET', 'HEAD'], maxAge: PREFLIGHT_MAX_AGE };
  }
  return {
    origin: corsOrigin(env),
    credentials: true,
    methods: APP_METHODS,
    // If-Match: the web app's edits say which version they build on (409 if it moved).
    // X-App-Version / -Platform: which app is calling (see app-version.ts).
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Farm-Id', 'If-Match', 'X-App-Version', 'X-App-Platform'],
    // Every call carries a token, so the browser asks "may I?" (an OPTIONS
    // preflight) before each one: a whole extra round trip on a weak phone
    // signal. Let it remember the answer for a day.
    maxAge: PREFLIGHT_MAX_AGE,
  };
}

/**
 * What main.ts hands @fastify/cors: the settings for each request. A bare
 * function would be read by Fastify as a plugin-options factory, so it goes
 * in as `{ delegator }`.
 */
export function corsDelegator(req: { url?: string }, cb: (err: null, opts: object) => void): void {
  cb(null, corsOptionsFor(req.url));
}
