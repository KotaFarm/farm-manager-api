import { afterEach, describe, expect, it, vi } from 'vitest';
import { InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { SignJWT } from 'jose';
import {
  PREVIEW_TTL_MINUTES,
  WORKER_TOKEN_AUDIENCE,
  WORKER_TOKEN_ISSUER,
  WorkerTokenService,
} from '../../../src/common/auth/worker-token.service';

const SECRET = 'a-worker-secret-that-is-long-enough-123';
const worker = { id: 'w-1', farmId: 'f-1', tokenVersion: 3 };

describe('WorkerTokenService', () => {
  afterEach(() => vi.useRealTimers());

  it('signs a token that verifies back to the same worker', async () => {
    vi.stubEnv('WORKER_JWT_SECRET', SECRET);
    const svc = new WorkerTokenService();
    const { token, expiresAt } = await svc.sign(worker);
    expect(svc.isWorkerToken(token)).toBe(true);
    expect(await svc.verify(token)).toEqual({ workerId: 'w-1', farmId: 'f-1', version: 3, preview: false });
    // default lifetime: 30 days
    const days = (expiresAt.getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it('signs an Owner\'s "View as" preview login that says so and lasts an hour', async () => {
    vi.stubEnv('WORKER_JWT_SECRET', SECRET);
    const svc = new WorkerTokenService();
    const { token, expiresAt } = await svc.sign(worker, { preview: true });
    expect(await svc.verify(token)).toEqual({ workerId: 'w-1', farmId: 'f-1', version: 3, preview: true });
    const minutes = (expiresAt.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(PREVIEW_TTL_MINUTES - 1);
    expect(minutes).toBeLessThanOrEqual(PREVIEW_TTL_MINUTES);
  });

  it('honours WORKER_TOKEN_TTL_DAYS', async () => {
    vi.stubEnv('WORKER_JWT_SECRET', SECRET);
    vi.stubEnv('WORKER_TOKEN_TTL_DAYS', '2');
    const { expiresAt } = await new WorkerTokenService().sign(worker);
    expect(Math.round((expiresAt.getTime() - Date.now()) / 86400000)).toBe(2);
  });

  it('refuses to work without a long enough secret', async () => {
    vi.stubEnv('WORKER_JWT_SECRET', 'short');
    const svc = new WorkerTokenService();
    await expect(svc.sign(worker)).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(svc.verify('x.y.z')).rejects.toBeInstanceOf(InternalServerErrorException);
    vi.stubEnv('WORKER_JWT_SECRET', undefined as unknown as string);
    delete process.env.WORKER_JWT_SECRET;
    await expect(svc.sign(worker)).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('rejects tampered, foreign and expired tokens', async () => {
    vi.stubEnv('WORKER_JWT_SECRET', SECRET);
    const svc = new WorkerTokenService();
    const { token } = await svc.sign(worker);
    // Change a character in the middle of the signature. (Changing the last
    // characters can leave the signature bytes unchanged: base64url's final
    // character carries spare bits, which made this test flaky.)
    const sigStart = token.lastIndexOf('.') + 1;
    const i = sigStart + 10;
    const tampered = token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1);
    await expect(svc.verify(tampered)).rejects.toBeInstanceOf(UnauthorizedException);

    const otherAudience = await new SignJWT({ farmId: 'f-1', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('w-1')
      .setIssuer(WORKER_TOKEN_ISSUER)
      .setAudience('authenticated')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));
    await expect(svc.verify(otherAudience)).rejects.toBeInstanceOf(UnauthorizedException);

    const expired = await new SignJWT({ farmId: 'f-1', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('w-1')
      .setIssuer(WORKER_TOKEN_ISSUER)
      .setAudience(WORKER_TOKEN_AUDIENCE)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(SECRET));
    await expect(svc.verify(expired)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('tells worker tokens apart from Supabase tokens and garbage', async () => {
    const svc = new WorkerTokenService();
    const supabase = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('https://x.supabase.co/auth/v1')
      .sign(new TextEncoder().encode(SECRET));
    expect(svc.isWorkerToken(supabase)).toBe(false);
    expect(svc.isWorkerToken('not-a-jwt')).toBe(false);
  });
});
