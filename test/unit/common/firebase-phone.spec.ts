import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, type JWK, type KeyLike } from 'jose';
import { FirebasePhone, PhoneTokenError, firebaseProjectId } from '../../../src/common/auth/firebase-phone';
import { maskPhone, normalizePhone } from '../../../src/common/utils/phone';

const jwks: { keys: JWK[] } = { keys: [] };
vi.mock('jose', async (orig) => {
  const real = await orig<typeof import('jose')>();
  return { ...real, createRemoteJWKSet: vi.fn(() => real.createLocalJWKSet(jwks as never)) };
});

describe('phone numbers', () => {
  it('reads Indian numbers as typed, and US ones with +1', () => {
    for (const typed of ['98765 43210', '098765 43210', '+91 98765-43210', '919876543210', '+919876543210']) {
      expect(normalizePhone(typed)).toBe('+919876543210');
    }
    expect(normalizePhone('+1 (555) 234-5678')).toBe('+15552345678');
  });

  it('refuses what we cannot text', () => {
    for (const typed of ['', '12345', '5876543210', '+44 7911 123456', '15552345678', '+1 055 234 5678', '+91 12345 67890']) {
      expect(normalizePhone(typed)).toBeNull();
    }
  });

  it('shows only the last 4 digits', () => {
    expect(maskPhone('+919876543210')).toBe('••••3210');
  });
});

describe('FirebasePhone', () => {
  const PROJECT = 'kovana-farm';
  let privateKey: KeyLike;
  let otherKey: KeyLike;

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    otherKey = (await generateKeyPair('RS256')).privateKey;
    jwks.keys = [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }];
  });
  beforeEach(() => vi.stubEnv('FIREBASE_PROJECT_ID', PROJECT));
  afterEach(() => vi.unstubAllEnvs());

  const now = () => Math.floor(Date.now() / 1000);
  function token(claims: Record<string, unknown> = {}, opts: { key?: KeyLike; iss?: string; aud?: string } = {}) {
    return new SignJWT({ phone_number: '+919876543210', auth_time: now() - 30, firebase: { sign_in_provider: 'phone' }, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.iss ?? `https://securetoken.google.com/${PROJECT}`)
      .setAudience(opts.aud ?? PROJECT)
      .setSubject('fb-user')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(opts.key ?? privateKey);
  }

  it('is on only with FIREBASE_PROJECT_ID', () => {
    expect(new FirebasePhone().enabled()).toBe(true);
    vi.stubEnv('FIREBASE_PROJECT_ID', ' ');
    expect(firebaseProjectId()).toBeNull();
    expect(new FirebasePhone().enabled()).toBe(false);
  });

  it('answers the phone number Google verified in a fresh token', async () => {
    const fb = new FirebasePhone();
    expect(await fb.verifiedPhone(await token())).toBe('+919876543210');
    expect(await fb.verifiedPhone(await token())).toBe('+919876543210'); // keys fetched once
  });

  it('refuses other projects, other keys, other sign-in kinds, no number, an old code, and when off', async () => {
    const fb = new FirebasePhone();
    const bad = [
      await token({}, { aud: 'someone-else' }),
      await token({}, { iss: 'https://securetoken.google.com/someone-else' }),
      await token({}, { key: otherKey }),
      await token({ firebase: { sign_in_provider: 'password' } }),
      await token({ firebase: undefined }),
      await token({ phone_number: undefined }),
      await token({ phone_number: '' }),
      await token({ auth_time: now() - 11 * 60 }),
      await token({ auth_time: undefined }),
      'not-a-token',
    ];
    for (const t of bad) await expect(fb.verifiedPhone(t)).rejects.toBeInstanceOf(PhoneTokenError);
    vi.stubEnv('FIREBASE_PROJECT_ID', '');
    await expect(fb.verifiedPhone(await token())).rejects.toThrow('not set up');
  });
});
