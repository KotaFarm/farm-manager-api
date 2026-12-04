import { describe, expect, it } from 'vitest';
import { clientIp, createRateLimitHook } from '../../../src/common/http/rate-limit';
import { APP_ORIGIN, corsOptionsFor, corsOrigin, isProduction } from '../../../src/common/http/cors';

function reply() {
  const r = {
    status: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    code(s: number) { r.status = s; return r; },
    header(n: string, v: string) { r.headers[n] = v; return r; },
    send(b: unknown) { r.body = b; return r; },
  };
  return r;
}
const req = (url: string, ip = '1.2.3.4', method = 'GET') => ({ method, url, headers: { 'x-real-ip': ip } });

describe('rate limit', () => {
  it('lets a device make `limit` calls per window, then answers 429 with Retry-After', async () => {
    let t = 1_000;
    const hook = createRateLimitHook({ limit: 3, signInLimit: 1, windowMs: 60_000, now: () => t });
    for (let i = 0; i < 3; i++) expect(await hook(req('/v1/activities'), reply())).toBeUndefined();
    const r = reply();
    await hook(req('/v1/activities'), r);
    expect(r.status).toBe(429);
    expect(r.headers['Retry-After']).toBe('60');
    expect(r.body).toEqual({
      statusCode: 429,
      error: { code: 'RATE_LIMITED', message: 'Too many requests from this device. Try again in 60 seconds.' },
    });
    // Another device is not affected; preflights are never counted.
    expect(await hook(req('/v1/activities', '5.6.7.8'), reply())).toBeUndefined();
    expect(await hook(req('/v1/activities', '1.2.3.4', 'OPTIONS'), reply())).toBeUndefined();
    t += 60_000; // a new window
    expect(await hook(req('/v1/activities'), reply())).toBeUndefined();
  });

  it('sign-in endpoints have their own, lower limit', async () => {
    const hook = createRateLimitHook({ limit: 100, signInLimit: 2, windowMs: 60_000, now: () => 0 });
    for (const url of ['/v1/worker-auth/login', '/v1/worker-auth/device']) expect(await hook(req(url), reply())).toBeUndefined();
    const r = reply();
    await hook(req('/v1/auth/login-event'), r);
    expect(r.status).toBe(429);
    expect(await hook(req('/v1/farms'), reply())).toBeUndefined(); // other calls still fine
    expect(await hook(req('/v1/worker-auth/me'), reply())).toBeUndefined(); // not a sign-in
  });

  it('forgets finished windows when it tracks too many devices', async () => {
    let t = 0;
    const hook = createRateLimitHook({ limit: 1, signInLimit: 1, windowMs: 10, now: () => t });
    for (let i = 0; i <= 10_001; i++) await hook(req('/v1/x', `ip${i}`), reply());
    t = 20;
    expect(await hook(req('/v1/x', 'ip0'), reply())).toBeUndefined();
  });

  it('uses the defaults when given no options', async () => {
    expect(await createRateLimitHook()(req('/v1/x'), reply())).toBeUndefined();
  });

  it("reads the caller's address from Vercel's headers", () => {
    expect(clientIp({ method: 'GET', url: '/', headers: { 'x-real-ip': '9.9.9.9' } })).toBe('9.9.9.9');
    expect(clientIp({ method: 'GET', url: '/', headers: { 'x-forwarded-for': '8.8.8.8, 10.0.0.1' } })).toBe('8.8.8.8');
    expect(clientIp({ method: 'GET', url: '/', headers: { 'x-forwarded-for': ['7.7.7.7'] } })).toBe('7.7.7.7');
    expect(clientIp({ method: 'GET', url: '/', headers: {}, ip: '6.6.6.6' })).toBe('6.6.6.6');
    expect(clientIp({ method: 'GET', url: '/', headers: { 'x-real-ip': '' } })).toBe('unknown');
  });
});

describe('CORS origins', () => {
  it('CORS_ORIGIN wins; production defaults to the app; development allows any page', () => {
    expect(corsOrigin({ CORS_ORIGIN: 'https://a.com, ,https://b.com' })).toEqual(['https://a.com', 'https://b.com']);
    expect(corsOrigin({ CORS_ORIGIN: ' ', VERCEL_ENV: 'production' })).toEqual([APP_ORIGIN]);
    expect(corsOrigin({ NODE_ENV: 'production' })).toEqual([APP_ORIGIN]);
    expect(corsOrigin({ NODE_ENV: 'development' })).toBe(true);
    expect(corsOrigin()).toBe(true); // tests run with NODE_ENV=test
    expect(isProduction()).toBe(false);
  });

  it('the public API is open to every website, GET only and without credentials', () => {
    const prod = { VERCEL_ENV: 'production' };
    for (const url of ['/v1/public/farms/kovana', '/v1/public/farms/kovana/harvests?limit=5', '/v1/public/docs', '/v1/public']) {
      expect(corsOptionsFor(url, prod)).toEqual({ origin: '*', methods: ['GET', 'HEAD'], maxAge: 86400 });
    }
    // Look-alikes and everything else keep the app-only rule.
    for (const url of ['/v1/publicity', '/v1/farms', '/public/farms/kovana', undefined]) {
      expect(corsOptionsFor(url, prod)).toEqual(expect.objectContaining({ origin: [APP_ORIGIN], credentials: true }));
    }
    expect(corsOptionsFor('/v1/farms').origin).toBe(true);
  });

  it('the app pattern matches the app and its copies, nothing else', () => {
    for (const ok of ['https://kovana-farm-app.vercel.app', 'https://kovana-farm-app-staging.vercel.app']) expect(APP_ORIGIN.test(ok)).toBe(true);
    for (const bad of ['https://evil.example', 'https://kovana-farm-app.vercel.app.evil.com', 'http://kovana-farm-app.vercel.app', 'https://evilkovana-farm-app.vercel.app']) {
      expect(APP_ORIGIN.test(bad)).toBe(false);
    }
  });
});
