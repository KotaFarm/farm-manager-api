import { createHash } from 'node:crypto';

/** The bits of a Fastify request and reply the hook uses. */
interface Req {
  method: string;
  headers: Record<string, string | string[] | undefined>;
}
interface Reply {
  statusCode: number;
  getHeader(name: string): unknown;
  header(name: string, value: string): unknown;
  code(status: number): unknown;
}

/**
 * Saves phones re-downloading data that hasn't changed. Every successful
 * GET answer gets an ETag (a fingerprint of the body). The browser keeps the
 * answer and, next time, asks "still this one?"; if the new body has the same
 * fingerprint the API answers 304 with no body and the browser reuses its copy.
 *
 * Safe across people and farms: the server always builds the answer for the
 * caller first and only skips sending it if it is byte-for-byte the same.
 * `private` keeps shared caches (Vercel's edge) out of it; `no-cache` means
 * the browser must always ask before reusing.
 */
export function etagHook(req: Req, reply: Reply, payload: unknown, done: (err: null, payload: unknown) => void): void {
  if (req.method !== 'GET' || reply.statusCode !== 200 || !(typeof payload === 'string' || Buffer.isBuffer(payload))) {
    return done(null, payload);
  }
  const tag = `W/"${createHash('sha1').update(payload).digest('base64url')}"`;
  reply.header('ETag', tag);
  if (!reply.getHeader('cache-control')) reply.header('Cache-Control', 'private, no-cache');
  reply.header('Vary', 'Authorization, X-Farm-Id');
  const asked = req.headers['if-none-match'];
  const tags = (Array.isArray(asked) ? asked.join(',') : (asked ?? '')).split(',').map((t) => t.trim());
  if (tags.includes(tag)) {
    reply.code(304);
    return done(null, '');
  }
  done(null, payload);
}
