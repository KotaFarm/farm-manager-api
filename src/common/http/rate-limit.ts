import { errorBody, requestIdOf } from './api-error';

/**
 * A small per-device (per IP address) request limit. The API runs as many
 * short-lived serverless copies, so each copy counts on its own: this
 * slows down one device hammering the API, it is not a hard global cap.
 * Sign-in endpoints get a much lower limit than everything else.
 *
 * The address comes from Vercel's x-real-ip / x-forwarded-for, which
 * Vercel sets itself (a caller can't fake them there).
 */
export interface RateLimitOptions {
  /** Requests per window for most endpoints. */
  limit: number;
  /** Requests per window for sign-in endpoints. */
  signInLimit: number;
  windowMs: number;
  /** For tests. */
  now?: () => number;
}

export const DEFAULT_RATE_LIMIT: RateLimitOptions = { limit: 300, signInLimit: 30, windowMs: 60_000 };

/** Endpoints where guessing would pay: farm codes, PINs, Google sign-in. */
const SIGN_IN = /^\/v1\/(worker-auth\/(device|login|google|link-google)|auth\/login-event)\b/;

const MAX_TRACKED = 10_000;

interface Req {
  method: string;
  url: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}
interface Reply {
  code(status: number): Reply;
  header(name: string, value: string): Reply;
  send(body: unknown): Reply;
}

function first(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s?.split(',')[0]?.trim() || undefined;
}

/** The caller's address, as Vercel reports it. */
export function clientIp(req: Req): string {
  return first(req.headers['x-real-ip']) ?? first(req.headers['x-forwarded-for']) ?? req.ip ?? 'unknown';
}

export function createRateLimitHook(opts: RateLimitOptions = DEFAULT_RATE_LIMIT) {
  const now = opts.now ?? Date.now;
  const windows = new Map<string, { count: number; resetAt: number }>();

  return async function rateLimitHook(req: Req, reply: Reply): Promise<Reply | undefined> {
    if (req.method === 'OPTIONS') return undefined; // CORS preflights
    const signIn = SIGN_IN.test(req.url);
    const key = `${signIn ? 's' : 'a'}:${clientIp(req)}`;
    const t = now();
    if (windows.size > MAX_TRACKED) {
      for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k);
    }
    let w = windows.get(key);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + opts.windowMs };
      windows.set(key, w);
    }
    w.count += 1;
    if (w.count <= (signIn ? opts.signInLimit : opts.limit)) return undefined;
    const wait = Math.max(1, Math.ceil((w.resetAt - t) / 1000));
    return reply
      .code(429)
      .header('Retry-After', String(wait))
      .send(errorBody(429, `Too many requests from this device. Try again in ${wait} seconds.`, requestIdOf(req)));
  };
}
