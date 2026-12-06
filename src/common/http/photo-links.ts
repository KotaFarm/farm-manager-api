import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Farm photos live in a PRIVATE Supabase bucket. The database keeps each
 * photo's canonical address (SUPABASE_URL/storage/v1/object/public/<bucket>/<path>,
 * the same one phones get back from POST /v1/uploads/photo), but nobody
 * can open that address directly.
 *
 * On the way out, every JSON or CSV answer has those addresses swapped for a
 * signed API link, /v1/photos?p=<path>&e=<expiry>&s=<signature>, which
 * redirects to a 10-minute Supabase link (PhotosController). Links last
 * one to two weeks (until the end of the week, UTC, plus LINK_DAYS) and stay
 * the same all week, so ETags, 304s and image caches keep working.
 *
 * On the way in, a request body that sends one of our links back (an owner
 * editing a record from the saved copy) is turned back into the canonical
 * address first, so the database never stores a link that expires.
 */
export const LINK_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PhotoLinkConfig {
  /** Canonical address prefix, ending in "/". */
  prefix: string;
  key: Buffer;
}

/** Null when photo storage or the signing secret isn't set up (nothing is rewritten). */
export function photoLinkConfig(env: NodeJS.ProcessEnv = process.env): PhotoLinkConfig | null {
  const base = (env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const secret = env.WORKER_JWT_SECRET ?? '';
  if (!base || secret.length < 32) return null;
  const bucket = env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
  return {
    prefix: `${base}/storage/v1/object/public/${bucket}/`,
    // A key of its own, derived from the server secret, so a photo link can never be used as a login.
    key: createHmac('sha256', secret).update('farm-photo-links').digest(),
  };
}

/**
 * Expiry (unix seconds) of links made at `now`: the end of this week
 * (Sunday midnight UTC) plus LINK_DAYS, so 7-14 days. A photo's link stays
 * the same all week, so phones and Vercel's edge keep the image a week
 * instead of fetching it again every day.
 */
export function linkExpiry(now: number): number {
  const day = Math.floor(now / DAY_MS);
  // Day 0 (1 Jan 1970) was a Thursday: (day + 3) % 7 counts days since Monday.
  const nextMonday = day - ((day + 3) % 7) + 7;
  return ((nextMonday + LINK_DAYS) * DAY_MS) / 1000;
}

export function signature(cfg: PhotoLinkConfig, path: string, expiry: number): string {
  return createHmac('sha256', cfg.key).update(`${path}\n${expiry}`).digest('base64url').slice(0, 32);
}

/** True when `sig` is ours for this path and expiry (constant-time compare). */
export function validSignature(cfg: PhotoLinkConfig, path: string, expiry: number, sig: string): boolean {
  const want = Buffer.from(signature(cfg, path, expiry));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A storage path we will sign: "<farm uuid>/…", no ".." step, no control characters, ? or #. */
export function safePath(path: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^[0-9a-f-]{36}\/[^\\?#\u0000-\u001f]+$/i.test(path) && !path.split('/').includes('..');
}

/** Stored addresses keep the path URI-encoded (imported names can have spaces). */
function decodePath(raw: string): string | null {
  try {
    return decodeURI(raw);
  } catch {
    return null;
  }
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Which addresses an answer may sign. A farm's answer signs only its own
 * folder, and farm documents (Owners only) only on /v1/farm-documents:
 * otherwise an address someone typed into a note (another farm's photo, or
 * an Owner's document) came back as a working link.
 */
export interface SignScope {
  farmId?: string;
  documents: boolean;
}

/** Swap every canonical photo address in `text` for a signed API link. */
export function toSignedLinks(
  text: string,
  cfg: PhotoLinkConfig,
  apiOrigin: string,
  now: number,
  scope: SignScope = { documents: true },
): string {
  if (!text.includes(cfg.prefix)) return text;
  const e = linkExpiry(now);
  const allowed = (path: string) => {
    const [farm, folder] = path.split('/');
    if (scope.farmId && farm !== scope.farmId) return false;
    return scope.documents || folder !== 'documents';
  };
  // The path ends at a quote, space, comma or bracket (JSON strings, CSV cells, space-separated lists).
  return text.replace(new RegExp(`${escape(cfg.prefix)}([^\\s"',<>\\\\|]+)`, 'g'), (whole, raw: string) => {
    const path = decodePath(raw);
    return path && safePath(path) && allowed(path) ? `${apiOrigin}/v1/photos?p=${encodeURIComponent(path)}&e=${e}&s=${signature(cfg, path, e)}` : whole;
  });
}

const LINK = /^https?:\/\/[^/]+\/v1\/photos\?p=([^&]+)&e=(\d+)&s=([A-Za-z0-9_-]+)$/;

/** One of our signed links → the canonical address it stands for; anything else unchanged. */
export function toCanonical(value: string, cfg: PhotoLinkConfig): string {
  const m = LINK.exec(value);
  if (!m) return value;
  let path: string;
  try {
    path = decodeURIComponent(m[1]);
  } catch {
    return value;
  }
  // An expired link is still ours: a record being re-saved keeps its photo.
  return safePath(path) && validSignature(cfg, path, Number(m[2]), m[3]) ? cfg.prefix + encodeURI(path) : value;
}

/** Walk a parsed request body and turn our signed links back into canonical addresses. */
export function canonicalizeBody(body: unknown, cfg: PhotoLinkConfig, depth = 0): unknown {
  if (depth > 8) return body;
  if (typeof body === 'string') return toCanonical(body, cfg);
  if (Array.isArray(body)) return body.map((v) => canonicalizeBody(v, cfg, depth + 1));
  if (body && typeof body === 'object') {
    for (const [k, v] of Object.entries(body)) (body as Record<string, unknown>)[k] = canonicalizeBody(v, cfg, depth + 1);
  }
  return body;
}

interface Req {
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  url?: string;
  /** Set by FarmAccessGuard on farm endpoints. */
  farmContext?: { farmId: string };
}

/** What this request's answer may sign (see SignScope). */
export function signScope(req: Req): SignScope {
  return { farmId: req.farmContext?.farmId, documents: /^\/v1\/farm-documents(\/|\?|$)/.test(req.url ?? '') };
}
interface Reply {
  getHeader(name: string): unknown;
}

function header(req: Req, name: string): string | undefined {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || undefined;
}

/** This API's own address, as the caller reached it (behind Vercel's proxy too). */
export function apiOrigin(req: Req): string {
  const proto = header(req, 'x-forwarded-proto') ?? 'http';
  const host = header(req, 'x-forwarded-host') ?? header(req, 'host') ?? 'localhost';
  return `${proto}://${host}`;
}

/** onSend: sign photo addresses in JSON and CSV answers. Register it before the ETag hook. */
export function createPhotoLinksHook(cfg: PhotoLinkConfig | null = photoLinkConfig(), now: () => number = Date.now) {
  return function photoLinksHook(req: Req, reply: Reply, payload: unknown, done: (err: null, payload: unknown) => void): void {
    const type = String(reply.getHeader('content-type') ?? '');
    if (!cfg || typeof payload !== 'string' || !/json|csv/.test(type)) return done(null, payload);
    done(null, toSignedLinks(payload, cfg, apiOrigin(req), now(), signScope(req)));
  };
}

/** preHandler: signed links sent back in a body become canonical addresses again. */
export function createPhotoBodyHook(cfg: PhotoLinkConfig | null = photoLinkConfig()) {
  return function photoBodyHook(req: Req, _reply: unknown, done: () => void): void {
    if (cfg && req.body && typeof req.body === 'object') canonicalizeBody(req.body, cfg);
    done();
  };
}
