import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiSpend } from '../../../src/common/ai/ai-spend';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import { photoAiConfig, type PhotoAiConfig } from '../../../src/modules/photo-feed/photo-ai.config';
import { PHOTOS_PER_ASK, photoLabelRequest, toPhotoCrops } from '../../../src/modules/photo-feed/photo-ai.logic';
import { PhotoAiService, RUN_MS } from '../../../src/modules/photo-feed/photo-ai.service';
import { PhotoLabelsCronController } from '../../../src/modules/photo-feed/photo-feed.controller';
import type { PhotoLabelsRepository } from '../../../src/modules/photo-feed/photo-labels.repository';

vi.mock('../../../src/common/monitoring/errors', () => ({ reportError: vi.fn(async () => undefined) }));

const crops = [{ id: '5', name: 'Okra', localName: 'भिंडी' }, { id: '6', name: 'Corn', localName: null }];
const cfg: PhotoAiConfig = { farms: ['kovana'], model: 'claude-sonnet-5-5', monthlyUsd: 2, apiOrigin: 'https://api' };

describe('photoAiConfig', () => {
  const on = { ASSIST_FARMS: 'Kovana, ', ANTHROPIC_API_KEY: 'k', VERCEL_PROJECT_PRODUCTION_URL: 'api.x' };
  it('follows the form help’s farms unless it has its own; off without farms, key or address', () => {
    expect(photoAiConfig(on)).toEqual({ farms: ['kovana'], model: 'claude-sonnet-5-5', monthlyUsd: 2, apiOrigin: 'https://api.x' });
    expect(photoAiConfig({ ...on, PHOTO_LABEL_FARMS: 'a', PHOTO_LABEL_MODEL: 'm', PHOTO_LABEL_MONTHLY_USD: '1', FARM_HEALTH_API_ORIGIN: 'https://o/' })).toEqual({ farms: ['a'], model: 'm', monthlyUsd: 1, apiOrigin: 'https://o' });
    expect(photoAiConfig({ ...on, ASSIST_FARMS: undefined, FARM_HEALTH_FARMS: 'b', PHOTO_LABEL_MONTHLY_USD: 'lots' })).toMatchObject({ farms: ['b'], monthlyUsd: 2 });
    expect(photoAiConfig({ ...on, PHOTO_LABEL_FARMS: '' })).toBeNull();
    expect(photoAiConfig({ ...on, ANTHROPIC_API_KEY: '' })).toBeNull();
    expect(photoAiConfig({ ...on, VERCEL_PROJECT_PRODUCTION_URL: undefined })).toBeNull();
    expect(photoAiConfig({})).toBeNull();
    expect(photoAiConfig()).toBeNull();
  });
});

it('the request has the crop list and each photo’s facts, never who took it; long notes are cut', () => {
  const req = photoLabelRequest('m', [
    { imageUrl: 'https://1', day: '2026-10-22', work: 'Weeding', place: 'Shade net', note: 'n'.repeat(300) },
    { imageUrl: 'https://2', day: '2026-10-21', work: null, place: null, note: null },
  ], crops);
  const content = req.messages[0].content as { type: string; text?: string; source?: unknown }[];
  expect(content[0].text).toContain('5 | Okra | भिंडी\n6 | Corn');
  expect(content[1].text).toBe(`Photo 1: 2026-10-22; work: Weeding; place: Shade net; note: ${'n'.repeat(200)}`);
  expect(content[2].source).toEqual({ type: 'url', url: 'https://1' });
  expect(content[3].text).toBe('Photo 2: 2026-10-21');
});

it('keeps only crops from the list on photos that were shown', () => {
  const answer = { photos: [{ photo: 1, cropId: '5' }, { photo: 2, cropId: '99' }, { photo: 9, cropId: '5' }, { photo: 0, cropId: '5' }, { photo: 1.5, cropId: '5' }, { photo: 3, cropId: null }, null] };
  expect(toPhotoCrops(answer, 3, crops)).toEqual(['5', null, null]);
  expect(toPhotoCrops(null, 2, crops)).toEqual([null, null]);
  expect(toPhotoCrops({ photos: 'x' }, 1, crops)).toEqual([null]);
});

describe('PhotoAiService', () => {
  const PREFIX = 'https://p.supabase.co/storage/v1/object/public/farm-photos/3f2a7c1e-0000-4000-8000-000000000001/activities/';
  beforeEach(() => {
    vi.stubEnv('WORKER_JWT_SECRET', 's'.repeat(40));
    vi.stubEnv('SUPABASE_URL', 'https://p.supabase.co');
    vi.stubEnv('SUPABASE_STORAGE_BUCKET', 'farm-photos');
  });
  afterEach(() => vi.unstubAllEnvs());

  function setup(photos: number, opts: { spent?: number; overall?: number; active?: boolean } = {}) {
    const rows = Array.from({ length: photos }, (_, i) => ({ photoId: BigInt(i + 1), url: `${PREFIX}${i}.jpg`, day: '2026-10-22', work: null, place: null, note: null }));
    const repo = {
      farmsBySlug: vi.fn(async () => [{ id: 'f1', slug: 'kovana' }]),
      spentSince: vi.fn(async () => opts.spent ?? 0),
      unlooked: vi.fn(async () => rows),
      names: vi.fn(async () => [[{ id: 5n, name: 'Okra', localName: null, active: opts.active ?? true, aliases: [] }], []]),
      saveLooks: vi.fn(async (..._a: unknown[]) => 1),
    };
    const answer = { photos: [{ photo: 1, cropId: '5' }] };
    const claude = {
      ask: vi.fn(async (..._a: unknown[]) => ({ model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 100 }, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] })),
    };
    const ai = { leftSince: vi.fn(async () => opts.overall ?? 5) };
    return { repo, claude, svc: new PhotoAiService(repo as unknown as PhotoLabelsRepository, claude as unknown as ClaudeClient, ai as unknown as AiSpend), rows };
  }

  it('looks at each photo once, in small groups, and saves crop and cost', async () => {
    const s = setup(PHOTOS_PER_ASK + 1);
    s.rows.push({ ...s.rows[0], photoId: 99n, url: 'https://elsewhere/x.jpg' });
    const out = await s.svc.run(cfg);
    expect(out).toEqual({ enabled: true, looked: PHOTOS_PER_ASK + 1, labelled: 2, costUsd: 0.006 });
    expect(s.claude.ask).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(s.claude.ask.mock.calls[0][0])).toContain('&w=1280');
    const looks = s.repo.saveLooks.mock.calls[1][1] as { photoId: bigint; cropId: bigint | null; costUsd: number }[];
    expect(looks).toEqual([{ photoId: 9n, cropId: 5n, costUsd: 0.003 }]);
    expect((s.repo.saveLooks.mock.calls[0][1] as { cropId: bigint | null }[])[1].cropId).toBeNull();
  });

  it('stops at its own cap, at the overall cap, and when time is up', async () => {
    for (const s of [setup(3, { spent: 2 }), setup(3, { overall: 0.001 })]) {
      expect((await s.svc.run(cfg)).looked).toBe(0);
      expect(s.claude.ask).not.toHaveBeenCalled();
    }
    const late = setup(3);
    let t = 0;
    expect((await late.svc.run(cfg, () => (t += RUN_MS + 1))).looked).toBe(0);
  });

  it('a failed request is left for a later run; the rest go on', async () => {
    const s = setup(PHOTOS_PER_ASK + 1);
    s.claude.ask.mockRejectedValueOnce(new Error('busy'));
    expect((await s.svc.run(cfg)).looked).toBe(1);
  });

  it('nothing to do without crops, settings or photo links', async () => {
    const s = setup(3, { active: false });
    expect((await s.svc.run(cfg)).looked).toBe(0);
    expect(await s.svc.run()).toMatchObject({ enabled: false });
    vi.stubEnv('WORKER_JWT_SECRET', '');
    expect(await s.svc.run(cfg)).toMatchObject({ enabled: false });
  });
});

describe('PhotoLabelsCronController', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('runs only with the cron secret', async () => {
    const ai = { run: vi.fn(async () => 'ran') };
    const c = new PhotoLabelsCronController(ai as never);
    vi.stubEnv('CRON_SECRET', '');
    expect(() => c.run('Bearer x')).toThrow(NotFoundException);
    vi.stubEnv('CRON_SECRET', 'x');
    expect(() => c.run('Bearer y')).toThrow(UnauthorizedException);
    expect(await c.run('Bearer x')).toBe('ran');
  });
});
