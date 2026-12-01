/**
 * Plain safety headers on every API answer. The API serves JSON (and the
 * /docs page), so nothing should sniff types, frame it, or leak the address.
 * HSTS is left to Vercel, which serves HTTPS only.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

export function securityHeadersHook(
  _req: unknown,
  reply: { header(name: string, value: string): unknown },
  payload: unknown,
  done: (err: null, payload: unknown) => void,
): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) reply.header(name, value);
  done(null, payload);
}
