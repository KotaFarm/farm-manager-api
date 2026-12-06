import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ORIGIN, corsDelegator } from '../../../src/common/http/cors';

/**
 * A real browser preflight through the real @fastify/cors with the settings
 * main.ts gives it. The bootstrap test only looked at the options object, so
 * when @fastify/cors's default (GET, HEAD, POST) silently applied, nothing
 * failed while browsers refused every PATCH and DELETE from the web app.
 */
async function preflight(method: string, url = '/v1/people/workers/abc') {
  const app = Fastify();
  await app.register(cors, { delegator: corsDelegator } as never);
  app.get('/*', async () => ({ ok: true }));
  const res = await app.inject({
    method: 'OPTIONS',
    url,
    headers: {
      origin: 'https://kovana-farm-app.vercel.app',
      'access-control-request-method': method,
      'access-control-request-headers': 'authorization,content-type,x-farm-id,if-match,x-app-version,x-app-platform',
    },
  });
  await app.close();
  return res;
}

/** Every HTTP method a controller in src/ answers (any file with @Controller). */
function methodsInUse(): string[] {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.ts')) {
        // Any file with a controller (some are named *.controllers.ts).
        const source = readFileSync(p, 'utf8');
        if (!source.includes('@Controller(')) continue;
        for (const m of source.matchAll(/@(Get|Post|Put|Patch|Delete|Head)\(/g)) found.add(m[1].toUpperCase());
      }
    }
  };
  walk(join(__dirname, '../../../src'));
  return [...found].sort();
}

afterEach(() => vi.unstubAllEnvs());

describe('CORS preflight from the web app (live settings)', () => {
  it('the app address is the one the rule allows', () => {
    expect(APP_ORIGIN.test('https://kovana-farm-app.vercel.app')).toBe(true);
  });

  it.each(methodsInUse())('allows %s, which an endpoint uses', async (method) => {
    vi.stubEnv('VERCEL_ENV', 'production');
    delete process.env.CORS_ORIGIN;
    const res = await preflight(method);
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://kovana-farm-app.vercel.app');
    expect(String(res.headers['access-control-allow-methods']).split(/,\s*/)).toContain(method);
    expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain('if-match');
  });

  it('the scan really finds the edit methods', () => {
    expect(methodsInUse()).toEqual(expect.arrayContaining(['DELETE', 'PATCH', 'POST', 'PUT']));
  });

  it('refuses another website', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    delete process.env.CORS_ORIGIN;
    const app = Fastify();
    await app.register(cors, { delegator: corsDelegator } as never);
    app.get('/*', async () => ({}));
    const res = await app.inject({ method: 'OPTIONS', url: '/v1/farms', headers: { origin: 'https://evil.example', 'access-control-request-method': 'PATCH' } });
    await app.close();
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('the public API stays read-only', async () => {
    const res = await preflight('GET', '/v1/public/farms/kovana');
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(String(res.headers['access-control-allow-methods'])).not.toContain('PATCH');
  });
});
