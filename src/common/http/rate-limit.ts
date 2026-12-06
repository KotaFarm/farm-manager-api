import { createHash } from 'node:crypto';
import { decodeJwt } from 'jose';
import { errorBody, requestIdOf } from './api-error';
import { PUBLIC_PATH } from './cors';

/**
 * A small request limit. The API runs as many short-lived serverless
 * copies, so each copy counts on its own: this slows down one caller
 * hammering the API, it is not a hard global cap.
 *
 * - Signed-in calls count per login (the token's subject: a worker or a
 *   person), `limit` each, so a whole farm behind one address (shared
 *   Wi-Fi, a mobile carrier's shared address) isn't throttled as one
 *   device. The address still has a larger cap, `addressLimit`, so made-up
 *   tokens can't multiply a flood (the subject is read without checking the
 *   signature: the guards check it right after).
 * - Calls without a token count per address, `limit`.
 * - Sign-in endpoints count per address, `signInLimit`, much lower.
 * - Public API calls with a partner key (`X-Api-Key`) count per key and per
 *   address, `partnerLimit` each (the key is checked right after, by
 *   `PartnerKeyGuard`; a wrong one is 401).
 *
 * The address comes from Vercel's x-real-ip / x-forwarded-for, which
 * Vercel sets itself (a caller can't fake them there).
 */
export interface RateLimitOptions {
  /** Requests per window per login, or per address without one. */
  limit: number;
  /** Requests per window per address for signed-in calls (all logins together). */
  addressLimit: number;
  /** Requests per window for sign-in endpoints. */
  signInLimit: number;
  /** Requests per window per partner key on the public API (and per address for keyed calls). */
  partnerLimit: number;
  windowMs: number;
  /** For tests. */
  now?: () => number;
}

export const DEFAULT_RATE_LIMIT: RateLimitOptions = { limit: 300, addressLimit: 1500, signInLimit: 30, partnerLimit: 3000, windowMs: 60_000 };

/** Endpoints where guessing would pay: farm codes, PINs, Google sign-in. */
const SIGN_IN = /^\/v1\/(worker-auth\/(device|login|google|link-google|code|code-login)|auth\/login-event)\b/;

const MAX_TRACKED = 10_000;

interface Req {
  method: string;
  url: string;
  /** The matched route (Fastify): its pattern, e.g. `/v1/worker-auth/login`, whatever spelling was sent. */
  routeOptions?: { url?: string };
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

/** Who a bearer token says it is (unverified), or undefined without a readable one. */
export function tokenSubject(req: Req): string | undefined {
  const header = first(req.headers['authorization']);
  if (!header?.startsWith('Bearer ')) return undefined;
  try {
    const sub = decodeJwt(header.slice(7)).sub;
    return typeof sub === 'string' && sub ? sub.slice(0, 100) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The path to match limits on: the route Fastify matched, else the raw URL.
 * The raw URL alone can be spelled differently for the same route
 * (`/v1/worker-auth/%6Cogin` is the login), which slipped past the
 * sign-in limit.
 */
export function routePath(req: Req): string {
  return req.routeOptions?.url || req.url;
}

/** The partner key sent to the public API, as a short fingerprint (never the key itself), or undefined. */
export function partnerKeyOf(req: Req): string | undefined {
  const key = PUBLIC_PATH.test(routePath(req)) ? first(req.headers['x-api-key']) : undefined;
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 32) : undefined;
}

export function createRateLimitHook(opts: RateLimitOptions = DEFAULT_RATE_LIMIT) {
  const now = opts.now ?? Date.now;
  const windows = new Map<string, { count: number; resetAt: number }>();

  /** Counts one call against `key`; the window if it is over `max`. */
  function over(key: string, max: number, t: number) {
    let w = windows.get(key);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + opts.windowMs };
      windows.set(key, w);
    }
    w.count += 1;
    return w.count > max ? w : undefined;
  }

  return async function rateLimitHook(req: Req, reply: Reply): Promise<Reply | undefined> {
    if (req.method === 'OPTIONS') return undefined; // CORS preflights
    const t = now();
    if (windows.size > MAX_TRACKED) {
      for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k);
    }
    const ip = clientIp(req);
    const signIn = SIGN_IN.test(routePath(req));
    const subject = signIn ? undefined : tokenSubject(req);
    const partner = partnerKeyOf(req);
    const hit = signIn
      ? over(`s:${ip}`, opts.signInLimit, t)
      : partner
        ? (over(`p:${partner}`, opts.partnerLimit, t) ?? over(`pn:${ip}`, opts.partnerLimit, t))
        : subject
          ? (over(`u:${subject}`, opts.limit, t) ?? over(`n:${ip}`, opts.addressLimit, t))
          : over(`a:${ip}`, opts.limit, t);
    if (!hit) return undefined;
    const wait = Math.max(1, Math.ceil((hit.resetAt - t) / 1000));
    return reply
      .code(429)
      .header('Retry-After', String(wait))
      .send(errorBody(429, `Too many requests from this device. Try again in ${wait} seconds.`, requestIdOf(req)));
  };
}
