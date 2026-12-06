import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { httpContext } from '../../helpers/mocks';

// Real ES256 verification, but against a local key set instead of the network.
const keys = vi.hoisted(() => ({ jwks: null as unknown }));
vi.mock('jose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jose')>();
  return { ...actual, createRemoteJWKSet: vi.fn(() => keys.jwks) };
});

const SECRET = 'supabase-dev-secret-at-least-32-characters';

const GOOGLE = { app_metadata: { provider: 'google', providers: ['google'] } };

async function hs256(claims: Record<string, unknown>, aud = 'authenticated', secret = SECRET) {
  return new SignJWT({ ...GOOGLE, ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('user-1')
    .setAudience(aud)
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(secret));
}

async function loadGuard() {
  vi.resetModules();
  const mod = await import('../../../src/common/guards/jwt-auth.guard');
  return new mod.JwtAuthGuard();
}

describe('JwtAuthGuard', () => {
  it('accepts a valid HS256 token and sets req.user', async () => {
    vi.stubEnv('SUPABASE_JWT_SECRET', SECRET);
    const guard = await loadGuard();
    const req = { headers: { authorization: `Bearer ${await hs256({ email: 'a@b.c' })}` } } as {
      headers: Record<string, string>;
      user?: unknown;
    };
    expect(await guard.canActivate(httpContext(req))).toBe(true);
    expect(req.user).toEqual({ id: 'user-1', email: 'a@b.c' });
  });

  it('passes on the Google name when Supabase has one', async () => {
    vi.stubEnv('SUPABASE_JWT_SECRET', SECRET);
    const guard = await loadGuard();
    const req = { headers: { authorization: `Bearer ${await hs256({ email: 'a@b.c', user_metadata: { full_name: ' Yogendra Mani ' } })}` } } as {
      headers: Record<string, string>;
      user?: { name?: string };
    };
    await guard.canActivate(httpContext(req));
    expect(req.user?.name).toBe('Yogendra Mani');
    const { googleName } = await import('../../../src/common/guards/jwt-auth.guard');
    expect(googleName({ user_metadata: { full_name: '', name: 'Yogi' } })).toBe('Yogi');
    expect(googleName({ user_metadata: { name: 5 } })).toBeUndefined();
    expect(googleName({})).toBeUndefined();
  });

  it('uses SUPABASE_JWT_AUD when set', async () => {
    vi.stubEnv('SUPABASE_JWT_SECRET', SECRET);
    vi.stubEnv('SUPABASE_JWT_AUD', 'custom');
    const guard = await loadGuard();
    const good = { headers: { authorization: `Bearer ${await hs256({}, 'custom')}` } };
    expect(await guard.canActivate(httpContext(good))).toBe(true);
    const bad = { headers: { authorization: `Bearer ${await hs256({})}` } };
    await expect(guard.canActivate(httpContext(bad))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts only Google sign-ins (email + password could claim anyone\'s address)', async () => {
    vi.stubEnv('SUPABASE_JWT_SECRET', SECRET);
    const guard = await loadGuard();
    const call = async (claims: Record<string, unknown>) =>
      guard.canActivate(httpContext({ headers: { authorization: `Bearer ${await hs256(claims)}` } }));
    for (const app_metadata of [undefined, { provider: 'email', providers: ['email'] }, { provider: 'email' }]) {
      await expect(call({ app_metadata, email: 'gaganmani90@gmail.com' })).rejects.toThrow('Please sign in with Google');
    }
    // An email account that later linked Google signs in with Google.
    expect(await call({ app_metadata: { provider: 'email', providers: ['email', 'google'] } })).toBe(true);
  });

  it('rejects missing, malformed and wrongly signed tokens', async () => {
    delete process.env.SUPABASE_JWT_SECRET;
    const guard = await loadGuard(); // empty secret
    await expect(guard.canActivate(httpContext({}))).rejects.toThrow('Missing bearer token');
    await expect(guard.canActivate(httpContext({ headers: { authorization: 'Basic x' } }))).rejects.toThrow(
      'Missing bearer token',
    );
    await expect(
      guard.canActivate(httpContext({ headers: { authorization: 'Bearer nonsense' } })),
    ).rejects.toThrow('Invalid or expired token');
    const signedElsewhere = await hs256({}, 'authenticated', 'another-secret');
    await expect(
      guard.canActivate(httpContext({ headers: { authorization: `Bearer ${signedElsewhere}` } })),
    ).rejects.toThrow('Invalid or expired token');
  });

  it('refuses HS256 tokens when SUPABASE_JWT_SECRET is missing or short (anyone could sign them)', async () => {
    for (const secret of [undefined, '', 'short-secret']) {
      if (secret === undefined) delete process.env.SUPABASE_JWT_SECRET;
      else vi.stubEnv('SUPABASE_JWT_SECRET', secret);
      const guard = await loadGuard();
      const forged = await hs256({ email: 'owner@gmail.com' }, 'authenticated', secret ?? '');
      await expect(
        guard.canActivate(httpContext({ headers: { authorization: `Bearer ${forged}` } })),
      ).rejects.toThrow('Invalid or expired token');
    }
  });

  it('verifies asymmetric Supabase tokens against the project JWKS', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    keys.jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256' }] });
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    const guard = await loadGuard();
    const token = await new SignJWT({ ...GOOGLE, email: 'g@x.y' })
      .setProtectedHeader({ alg: 'ES256' })
      .setSubject('user-2')
      .setAudience('authenticated')
      .setExpirationTime('1h')
      .sign(privateKey);
    const req = { headers: { authorization: `Bearer ${token}` } } as { headers: object; user?: unknown };
    expect(await guard.canActivate(httpContext(req))).toBe(true);
    expect(req.user).toEqual({ id: 'user-2', email: 'g@x.y' });
  });

  it('cannot verify asymmetric tokens without SUPABASE_URL', async () => {
    delete process.env.SUPABASE_URL;
    const guard = await loadGuard();
    const { privateKey } = await generateKeyPair('ES256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setAudience('authenticated')
      .sign(privateKey);
    await expect(
      guard.canActivate(httpContext({ headers: { authorization: `Bearer ${token}` } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
