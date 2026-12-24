import { describe, expect, it } from 'vitest';
// @ts-expect-error plain script for CI, no types
import { TARGETS, needsBuild, startsItself, thatFit, units, unitsUsed } from '../../../scripts/ci/phone-builds.mjs';

const medium = () => 'medium';
const usage = (byPlatformAndSize: unknown) => ({
  account: { billingPeriod: { start: '2026-12-24T00:00:00Z' } },
  builds: { byPlatformAndSize },
});
const build = (platform: string, status: string, createdAt = '2026-12-25T00:00:00Z') => ({ platform, status, createdAt });
const outputs = (list: { output: string }[]) => list.map((t) => t.output);

describe('phone build limit', () => {
  it('weighs builds like the price list', () => {
    expect([units('ANDROID'), units('ios'), units('android', 'large'), units('IOS', 'large')]).toEqual([1, 2, 2, 4]);
  });

  it('starts only the iPhone build by itself while Android is off', () => {
    const auto = (env: Record<string, string>) => outputs(TARGETS.filter((t: { output: string }) => startsItself(t, env)));
    expect(auto({ PLAY_AUTO: 'true' })).toEqual(['ios']);
    expect(auto({ ANDROID_AUTO: 'false', PLAY_AUTO: 'true' })).toEqual(['ios']);
    expect(auto({ ANDROID_AUTO: 'true', PLAY_AUTO: 'true' })).toEqual(['ios', 'play', 'native']);
    expect(auto({ ANDROID_AUTO: 'true', PLAY_AUTO: 'false' })).toEqual(['ios', 'native']);
  });

  it('builds a native part once, and stops after two failures', () => {
    expect(needsBuild([])).toBe('yes');
    expect(needsBuild([{ status: 'ERRORED' }, { status: 'CANCELED' }])).toBe('yes');
    expect(needsBuild([{ status: 'ERRORED' }, { status: 'ERRORED' }])).toBe('gave-up');
    expect(needsBuild([{ status: 'ERRORED' }, { status: 'ERRORED' }, { status: 'FINISHED' }])).toBe('no');
    expect(needsBuild([{ status: 'IN_QUEUE' }])).toBe('no');
  });

  it('counts every app on the account, plus waiting and cancelled builds here', () => {
    const counts = [
      { platform: 'ios', resourceClass: 'medium', count: 4 },
      { platform: 'android', resourceClass: 'large', count: 1 },
    ];
    expect(unitsUsed(usage(counts), [], medium)).toBe(10);
    expect(unitsUsed(usage(counts), [
      build('IOS', 'FINISHED'), // already in the report
      build('IOS', 'IN_PROGRESS'),
      build('ANDROID', 'CANCELED'),
      build('IOS', 'IN_QUEUE', '2026-12-23T00:00:00Z'), // last period
    ], medium)).toBe(13);
  });

  it("never counts less than this app's own builds when the report is late", () => {
    expect(unitsUsed(usage([]), [build('IOS', 'FINISHED'), build('ANDROID', 'ERRORED')], medium)).toBe(3);
  });

  it('refuses a report it cannot read, so nothing starts', () => {
    expect(() => unitsUsed({}, [], medium)).toThrow();
    expect(() => unitsUsed(usage(undefined), [], medium)).toThrow();
  });

  it('starts only what fits, iPhone first', () => {
    expect(outputs(thatFit(TARGETS, 32, 36, medium))).toEqual(['ios', 'play', 'native']);
    expect(outputs(thatFit(TARGETS, 33, 36, medium))).toEqual(['ios', 'play']);
    expect(outputs(thatFit(TARGETS, 35, 36, medium))).toEqual(['play']);
    expect(thatFit(TARGETS, 36, 36, medium)).toEqual([]);
    expect(thatFit(TARGETS, 50, 36, medium)).toEqual([]);
  });
});
