import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { etagHook } from '../../../src/common/http/etag';
import { securityHeadersHook } from '../../../src/common/http/security-headers';
import { APP_ORIGIN } from '../../../src/common/http/cors';

// Stand-ins so importing main.ts boots nothing real.
const nest = vi.hoisted(() => {
  const app = {
    setGlobalPrefix: vi.fn(),
    useGlobalPipes: vi.fn(),
    useGlobalFilters: vi.fn(),
    useGlobalInterceptors: vi.fn(),
    enableCors: vi.fn(),
    addHook: vi.fn(),
    getHttpAdapter() {
      return { getInstance: () => ({ addHook: app.addHook }) };
    },
    listen: vi.fn(async () => undefined),
  };
  return { app, create: vi.fn(async () => app), setup: vi.fn(), createDocument: vi.fn(() => ({})) };
});
vi.mock('@nestjs/core', async (orig) => ({
  ...(await orig<typeof import('@nestjs/core')>()),
  NestFactory: { create: nest.create },
}));
vi.mock('@nestjs/swagger', async (orig) => ({
  ...(await orig<typeof import('@nestjs/swagger')>()),
  SwaggerModule: { setup: nest.setup, createDocument: nest.createDocument },
}));

/** The CORS settings main.ts gives a request for `url`. */
function corsFor(url: string): Record<string, unknown> {
  const { delegator: delegate } = nest.app.enableCors.mock.lastCall![0] as {
    delegator: (req: { url: string }, cb: (e: null, o: object) => void) => void;
  };
  let out: Record<string, unknown> = {};
  delegate({ url }, (_e, o) => (out = o as Record<string, unknown>));
  return out;
}

/** The function main.ts hands over to write the public API's document. */
const publicDocs = () => (nest.setup.mock.calls.find((c) => c[0] === 'public/docs')![2] as () => unknown)();

async function boot() {
  vi.resetModules();
  Object.values(nest.app).forEach((fn) => (fn as { mockClear?: () => void }).mockClear?.());
  await import('../../../src/main');
  await vi.waitFor(() => expect(nest.app.listen).toHaveBeenCalled());
}

describe('main.ts bootstrap', () => {
  it('configures prefix, validation, errors, CORS, docs and listens', async () => {
    vi.stubEnv('CORS_ORIGIN', 'https://a.com, https://b.com');
    vi.stubEnv('PORT', '4321');
    await boot();
    expect(nest.app.setGlobalPrefix).toHaveBeenCalledWith('v1');
    expect(nest.app.useGlobalPipes).toHaveBeenCalled();
    expect(nest.app.useGlobalFilters).toHaveBeenCalled();
    expect(nest.app.useGlobalInterceptors).toHaveBeenCalled();
    expect(corsFor('/v1/farms')).toEqual(expect.objectContaining({
      origin: ['https://a.com', 'https://b.com'],
      maxAge: 86400, // browsers skip the preflight round trip for a day
    }));
    // The public API is open to any website, whatever CORS_ORIGIN says.
    expect(corsFor('/v1/public/farms/kovana')).toEqual(expect.objectContaining({ origin: '*' }));
    expect(nest.setup).toHaveBeenCalledWith('docs', nest.app, {});
    // The public document is written when first asked for, not at every start.
    expect(nest.setup).toHaveBeenCalledWith('public/docs', nest.app, expect.any(Function), { useGlobalPrefix: true });
    const written = nest.createDocument.mock.calls.length;
    expect(publicDocs()).toEqual({});
    expect(nest.createDocument).toHaveBeenCalledTimes(written + 1);
    // main.ts is re-imported after resetModules, so compare the hook by name.
    expect(nest.app.addHook).toHaveBeenCalledWith('onSend', expect.objectContaining({ name: etagHook.name }));
    expect(nest.app.addHook).toHaveBeenCalledWith('onSend', expect.objectContaining({ name: securityHeadersHook.name }));
    expect(nest.app.addHook).toHaveBeenCalledWith('onRequest', expect.objectContaining({ name: 'rateLimitHook' }));
    expect(nest.app.addHook).toHaveBeenCalledWith('onRequest', expect.objectContaining({ name: 'appVersionHook' }));
    // Both documents list the error envelope.
    expect(nest.createDocument).toHaveBeenCalledWith(nest.app, expect.anything(), expect.objectContaining({ extraModels: [expect.any(Function)] }));
    expect(nest.app.addHook).toHaveBeenCalledWith('preHandler', expect.objectContaining({ name: 'photoBodyHook' }));
    // Photo links are signed before the ETag fingerprints the answer.
    const onSend = nest.app.addHook.mock.calls.filter((c) => c[0] === 'onSend').map((c) => (c[1] as { name: string }).name);
    expect(onSend.indexOf('photoLinksHook')).toBeLessThan(onSend.indexOf(etagHook.name));
    expect(nest.app.listen).toHaveBeenCalledWith(4321, '0.0.0.0');
  });

  it('on the live API: only the app may call from a browser, and /docs is hidden', async () => {
    delete process.env.CORS_ORIGIN;
    vi.stubEnv('VERCEL_ENV', 'production');
    nest.setup.mockClear();
    nest.createDocument.mockClear();
    await boot();
    expect(corsFor('/v1/farms')).toEqual(expect.objectContaining({ origin: [APP_ORIGIN] }));
    expect(corsFor('/v1/public/farms/kovana/harvests')).toEqual(expect.objectContaining({ origin: '*' }));
    // Only the public API's own docs are served.
    expect(nest.setup).toHaveBeenCalledTimes(1);
    expect(nest.setup).toHaveBeenCalledWith('public/docs', nest.app, expect.any(Function), { useGlobalPrefix: true });
    expect(nest.createDocument).not.toHaveBeenCalled(); // a start does no docs work
    vi.stubEnv('API_DOCS', 'on'); // a developer can turn them back on
    nest.setup.mockClear();
    await boot();
    expect(nest.setup).toHaveBeenCalledWith('docs', nest.app, {});
    vi.unstubAllEnvs();
  });

  it('defaults: any origin, port 3000', async () => {
    delete process.env.CORS_ORIGIN;
    delete process.env.PORT;
    await boot();
    expect(corsFor('/v1/farms')).toEqual(expect.objectContaining({ origin: true }));
    expect(nest.app.listen).toHaveBeenCalledWith(3000, '0.0.0.0');
  });

  it('serialises BigInt ids as strings', async () => {
    await boot();
    expect(JSON.stringify({ id: 42n })).toBe('{"id":"42"}');
  });
});

describe('PrismaService', () => {
  it('connects when the module starts', async () => {
    const svc = new PrismaService();
    const connect = vi.spyOn(svc, '$connect').mockResolvedValue(undefined);
    await svc.onModuleInit();
    expect(connect).toHaveBeenCalled();
  });
});

describe('modules', () => {
  it('all module files load (wiring is checked end-to-end separately)', async () => {
    const mods = await Promise.all([
      import('../../../src/app.module'),
      import('../../../src/prisma/prisma.module'),
      import('../../../src/modules/access/access.module'),
      import('../../../src/modules/activities/activities.module'),
      import('../../../src/modules/auth/auth.module'),
      import('../../../src/modules/catalog/catalog.module'),
      import('../../../src/modules/crops/crops.module'),
      import('../../../src/modules/farms/farms.module'),
      import('../../../src/modules/harvests/harvests.module'),
      import('../../../src/modules/public/public.module'),
      import('../../../src/modules/uploads/uploads.module'),
      import('../../../src/modules/workers/workers.module'),
    ]);
    for (const m of mods) expect(Object.values(m)[0]).toBeTypeOf('function');
  });
});
