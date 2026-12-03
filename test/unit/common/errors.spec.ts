import { afterEach, describe, expect, it, vi } from 'vitest';

const sentry = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn(), flush: vi.fn(async () => true) }));
vi.mock('@sentry/node', () => sentry);

import { reportError, scrub, startErrorReporting, stopErrorReporting } from '../../../src/common/monitoring/errors';

afterEach(() => {
  stopErrorReporting();
  sentry.init.mockClear();
  sentry.captureException.mockClear();
  sentry.flush.mockClear();
});

describe('error reporting', () => {
  it('is off without SENTRY_DSN: nothing is sent', async () => {
    expect(startErrorReporting({})).toBe(false);
    expect(startErrorReporting({ SENTRY_DSN: '  ' })).toBe(false);
    await reportError(new Error('x'));
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('is off on Vercel previews even with a DSN (they have no database and crash by design)', () => {
    expect(startErrorReporting({ SENTRY_DSN: 'https://k@o.ingest.sentry.io/1', VERCEL_ENV: 'preview' })).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it('with a DSN, sends the error, waits for it, and never sends private data', async () => {
    expect(startErrorReporting({ SENTRY_DSN: 'https://k@o.ingest.sentry.io/1', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: 'abc' })).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ environment: 'production', release: 'abc', sendDefaultPii: false, beforeSend: scrub }));
    const err = new Error('db down');
    await reportError(err);
    expect(sentry.captureException).toHaveBeenCalledWith(err);
    expect(sentry.flush).toHaveBeenCalled();
  });

  it('names the environment from NODE_ENV, else development', () => {
    startErrorReporting({ SENTRY_DSN: 'd', NODE_ENV: 'test' });
    expect(sentry.init.mock.calls[0][0].environment).toBe('test');
    startErrorReporting({ SENTRY_DSN: 'd' });
    expect(sentry.init.mock.calls[1][0].environment).toBe('development');
  });

  it('scrub removes bodies (PINs, tokens), headers, cookies and query strings', () => {
    const event = { message: 'm', request: { url: '/v1/worker-auth/login', data: { pin: '123456' }, headers: { authorization: 'Bearer t' }, cookies: { a: 'b' }, query_string: 'x=1' } };
    expect(scrub(event)).toEqual({ message: 'm', request: { url: '/v1/worker-auth/login' } });
    const bare = { message: 'no request' } as { message: string; request?: undefined };
    expect(scrub(bare)).toEqual({ message: 'no request' });
  });
});
