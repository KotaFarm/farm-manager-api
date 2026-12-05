import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { APP_TOO_OLD_MESSAGE, createAppVersionHook, isOlder, parseVersion } from '../../../src/common/http/app-version';
import { BAD_API_KEY_MESSAGE, hashPartnerKey, KEY_CACHE_MS, PartnerKeyGuard, TOUCH_EVERY_MS } from '../../../src/modules/public/partner-key.guard';
import type { PublicRepository } from '../../../src/modules/public/public.repository';
import { httpContext } from '../../helpers/mocks';

const runLater = vi.hoisted(() => vi.fn((work: () => Promise<unknown>) => void work()));
vi.mock('../../../src/modules/notifications/background', () => ({ runLater }));

function reply() {
  const r = { status: 0, body: undefined as unknown, code(s: number) { r.status = s; return r; }, send(b: unknown) { r.body = b; return r; } };
  return r;
}
const call = (version?: string | string[], method = 'GET') => ({ url: '/v1/farms', method, headers: version === undefined ? {} : { 'x-app-version': version } });

describe('app version', () => {
  it('reads versions and compares them part by part', () => {
    expect(parseVersion('1.4.2')).toEqual([1, 4, 2]);
    expect(parseVersion(' 2 ')).toEqual([2, 0, 0]);
    expect(parseVersion('1.10-beta.1')).toEqual([1, 10, 0]);
    for (const bad of [undefined, '', 'abc', '1..2', 'v1']) expect(parseVersion(bad)).toBeUndefined();
    expect(isOlder('1.9.9', '1.10.0')).toBe(true);
    expect(isOlder('1.10.0', '1.9.9')).toBe(false);
    expect(isOlder('1.2.0', '1.2')).toBe(false);
    expect(isOlder('garbage', '1.0.0')).toBe(false);
    expect(isOlder('0.1.0', undefined)).toBe(false);
  });

  it('asks older apps to update (426 APP_TOO_OLD) only when MIN_APP_VERSION is set', async () => {
    const hook = createAppVersionHook({ MIN_APP_VERSION: '1.3.0' });
    const r = reply();
    await hook(call('1.2.9'), r);
    expect(r.status).toBe(426);
    expect(r.body).toEqual({ statusCode: 426, error: { code: 'APP_TOO_OLD', message: APP_TOO_OLD_MESSAGE } });
    expect(await hook(call(['1.2.0']), reply())).toBeDefined();
    // Current apps, calls without the header (scripts, partners, older builds) and preflights pass.
    for (const c of [call('1.3.0'), call('2.0.0'), call(), call('1.0.0', 'OPTIONS')]) expect(await hook(c, reply())).toBeUndefined();
    expect(await createAppVersionHook({})(call('0.0.1'), reply())).toBeUndefined();
    expect(await createAppVersionHook()(call('0.0.1'), reply())).toBeUndefined();
  });
});

describe('partner keys', () => {
  const key = { id: 4n, revokedAt: null as Date | null, lastUsedAt: null as Date | null, farm: { slug: 'kovana' } };
  function setup(found: typeof key | null = { ...key }) {
    const repo = { findPartnerKey: vi.fn(async () => found), touchPartnerKey: vi.fn(async () => ({})) };
    const guard = new PartnerKeyGuard(repo as unknown as PublicRepository);
    let t = 1_000_000;
    guard.now = () => t;
    const ask = (apiKey?: string | string[], slug = 'kovana') =>
      guard.canActivate(httpContext({ headers: apiKey === undefined ? {} : { 'x-api-key': apiKey }, params: { slug } }));
    return { repo, guard, ask, advance: (ms: number) => (t += ms) };
  }

  it('stores and looks up keys by sha256 only', () => {
    expect(hashPartnerKey('kfp_abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPartnerKey('kfp_abc')).not.toContain('abc');
  });

  it('without a key nothing changes and nothing is looked up', async () => {
    const s = setup();
    expect(await s.ask()).toBe(true);
    expect(s.repo.findPartnerKey).not.toHaveBeenCalled();
  });

  it("accepts the farm's own key, notes when it was used (at most hourly) and remembers it a while", async () => {
    runLater.mockClear();
    const s = setup();
    expect(await s.ask('kfp_good')).toBe(true);
    expect(s.repo.findPartnerKey).toHaveBeenCalledWith(hashPartnerKey('kfp_good'));
    expect(s.repo.touchPartnerKey).toHaveBeenCalledWith(4n, new Date(1_000_000));
    expect(await s.ask(['kfp_good'])).toBe(true);
    expect(s.repo.findPartnerKey).toHaveBeenCalledTimes(1);
    expect(s.repo.touchPartnerKey).toHaveBeenCalledTimes(1);
    s.advance(KEY_CACHE_MS + 1);
    await s.ask('kfp_good');
    expect(s.repo.findPartnerKey).toHaveBeenCalledTimes(2);
    s.advance(TOUCH_EVERY_MS);
    await s.ask('kfp_good');
    expect(s.repo.touchPartnerKey).toHaveBeenCalledTimes(2);
  });

  it('refuses an unknown or revoked key, or one for another farm (401 BAD_API_KEY)', async () => {
    const err = { response: { code: 'BAD_API_KEY', message: BAD_API_KEY_MESSAGE } };
    await expect(setup(null).ask('kfp_x')).rejects.toMatchObject(err);
    await expect(setup({ ...key, revokedAt: new Date() }).ask('kfp_x')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(setup().ask('kfp_x', 'other')).rejects.toMatchObject(err);
    // A refused key is remembered too, so guessing doesn't cost a lookup each time.
    const s = setup(null);
    await expect(s.ask('kfp_x')).rejects.toThrow();
    await expect(s.ask('kfp_x')).rejects.toThrow();
    expect(s.repo.findPartnerKey).toHaveBeenCalledTimes(1);
  });

  it('keeps its memory small', async () => {
    const s = setup();
    for (let i = 0; i < 1001; i++) await s.ask(`kfp_${i}`);
    expect(s.repo.findPartnerKey).toHaveBeenCalledTimes(1001);
    await s.ask('kfp_0');
    expect(s.repo.findPartnerKey).toHaveBeenCalledTimes(1002);
  });
});
