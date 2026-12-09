import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIDEO_MONTHLY_MB, NOT_VIDEO, isVideoPath, isVideoType, videoMonthlyBytes } from '../../../src/common/utils/videos';

describe('videos', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('knows video types and stored video paths', () => {
    expect(isVideoType('video/mp4')).toBe(true);
    expect(isVideoType('image/jpeg')).toBe(false);
    expect(isVideoType('toString')).toBe(false);
    expect(isVideoPath('f1/videos/2026-12/a.mp4')).toBe(true);
    expect(isVideoPath('https://x/storage/v1/object/public/farm-photos/f1/activities/a.MOV')).toBe(true);
    expect(isVideoPath('f1/activities/2026-12/a.jpg')).toBe(false);
    expect(NOT_VIDEO).toEqual({ NOT: { url: { contains: '/videos/' } } });
  });

  it('reads VIDEO_MONTHLY_MB (default when unset, blank or not a number; never below 0)', () => {
    const mb = (n: number) => Math.round(n * 1024 * 1024);
    vi.stubEnv('VIDEO_MONTHLY_MB', undefined as unknown as string);
    delete process.env.VIDEO_MONTHLY_MB;
    expect(videoMonthlyBytes()).toBe(mb(DEFAULT_VIDEO_MONTHLY_MB));
    vi.stubEnv('VIDEO_MONTHLY_MB', ' ');
    expect(videoMonthlyBytes()).toBe(mb(DEFAULT_VIDEO_MONTHLY_MB));
    vi.stubEnv('VIDEO_MONTHLY_MB', 'lots');
    expect(videoMonthlyBytes()).toBe(mb(DEFAULT_VIDEO_MONTHLY_MB));
    vi.stubEnv('VIDEO_MONTHLY_MB', '50');
    expect(videoMonthlyBytes()).toBe(mb(50));
    vi.stubEnv('VIDEO_MONTHLY_MB', '-3');
    expect(videoMonthlyBytes()).toBe(0);
  });
});
