import { describe, expect, it, vi } from 'vitest';
import { etagHook } from '../../../src/common/http/etag';
import { SECURITY_HEADERS, securityHeadersHook } from '../../../src/common/http/security-headers';

function call(opts: { method?: string; status?: number; payload?: unknown; ifNoneMatch?: string | string[]; cacheControl?: string }) {
  const headers: Record<string, string> = {};
  if (opts.cacheControl) headers['cache-control'] = opts.cacheControl;
  const reply = {
    statusCode: opts.status ?? 200,
    getHeader: (n: string) => headers[n.toLowerCase()],
    header: vi.fn((n: string, v: string) => (headers[n.toLowerCase()] = v)),
    code: vi.fn((s: number) => (reply.statusCode = s)),
  };
  const done = vi.fn();
  etagHook(
    { method: opts.method ?? 'GET', headers: opts.ifNoneMatch === undefined ? {} : { 'if-none-match': opts.ifNoneMatch } },
    reply,
    'payload' in opts ? opts.payload : '{"a":1}',
    done,
  );
  return { headers, reply, sent: done.mock.calls[0][1] };
}

describe('etagHook', () => {
  it('fingerprints GET answers and lets the browser keep them, asking each time', () => {
    const { headers, sent, reply } = call({});
    expect(headers.etag).toMatch(/^W\/"[\w-]+"$/);
    expect(headers['cache-control']).toBe('private, no-cache');
    expect(headers.vary).toBe('Authorization, X-Farm-Id');
    expect(sent).toBe('{"a":1}');
    expect(reply.statusCode).toBe(200);
  });

  it('answers 304 with no body when the phone already has this exact answer', () => {
    const { headers } = call({});
    const again = call({ ifNoneMatch: `W/"other", ${headers.etag}` });
    expect(again.reply.statusCode).toBe(304);
    expect(again.sent).toBe('');
    expect(call({ ifNoneMatch: [headers.etag] }).reply.statusCode).toBe(304);
  });

  it('sends the body when it changed', () => {
    const { reply, sent } = call({ ifNoneMatch: 'W/"stale"' });
    expect(reply.statusCode).toBe(200);
    expect(sent).toBe('{"a":1}');
  });

  it('works on Buffer bodies and keeps a Cache-Control the route chose', () => {
    const { headers } = call({ payload: Buffer.from('x'), cacheControl: 'no-store' });
    expect(headers.etag).toBeDefined();
    expect(headers['cache-control']).toBe('no-store');
  });

  it('leaves writes, errors and streams alone', () => {
    for (const opts of [{ method: 'POST' }, { status: 404 }, { payload: { pipe: () => undefined } }]) {
      const { headers, reply } = call(opts);
      expect(headers.etag).toBeUndefined();
      expect(reply.code).not.toHaveBeenCalled();
    }
  });
});

describe('securityHeadersHook', () => {
  it('adds nosniff, no framing and no referrer to every answer', () => {
    const headers: Record<string, string> = {};
    const done = vi.fn();
    securityHeadersHook({}, { header: (n: string, v: string) => (headers[n] = v) }, 'body', done);
    expect(headers).toEqual(SECURITY_HEADERS);
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(done).toHaveBeenCalledWith(null, 'body');
  });
});
