import type { AiSpend } from '../../../src/common/ai/ai-spend';
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import { FarmHealthCronController, FarmReviewController } from '../../../src/modules/farm-health/farm-health.controller';
import { farmReviewConfig, type FarmReviewConfig } from '../../../src/modules/farm-health/farm-health.config';
import type { FarmHealthRepository } from '../../../src/modules/farm-health/farm-health.repository';
import type { FarmHealthService } from '../../../src/modules/farm-health/farm-health.service';
import {
  cropIdsIn,
  groupPhotoNotes,
  reviewEstimateUsd,
  reviewRequest,
  toReview,
  type ReviewStats,
} from '../../../src/modules/farm-health/farm-review.logic';
import { FarmReviewRepository } from '../../../src/modules/farm-health/farm-review.repository';
import { FarmReviewService, MAX_RUN_USD } from '../../../src/modules/farm-health/farm-review.service';
import { FarmReviewRunDto } from '../../../src/modules/farm-health/dto/farm-health.dto';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const FARM = '11111111-2222-3333-4444-555555555555';
const PREFIX = `https://s.co/storage/v1/object/public/farm-photos/${FARM}/`;
const cfg: FarmReviewConfig = { farms: ['kovana'], model: 'claude-opus-5-5', monthlyUsd: 1.5, perEntry: 1, apiOrigin: 'https://api.x', context: { kovana: 'Black clay soil.' } };
// Saturday 5 Dec 2026, 12:00 India time.
const NOW = Date.parse('2026-12-05T06:30:00Z');
const d = (s: string) => new Date(s);
const PHOTO_USD = 0.0072; // Opus 5.5, batch
const REVIEW_USD = 0.44;

const PROFILE = { place: 'Jhalipura, Kota', state: 'Rajasthan', country: null, area: 4, areaUnit: 'acre' };
const STATS: ReviewStats = {
  farm: PROFILE,
  from: '2026-02-17',
  to: '2026-12-05',
  harvests: [{ cropId: '5', crop: 'Guava', month: '2026-11', kg: 40, pickings: 4, high: 2, low: 0 }],
  sales: [
    { cropId: '5', crop: 'Guava', month: '2026-11', kg: 30, inr: 1800, sales: 3, buyers: 2 },
    { cropId: null, crop: null, month: '2026-11', kg: null, inr: 500, sales: 1, buyers: 1 },
  ],
  plantings: [{ cropId: '6', crop: 'Okra', field: 'Beds', sown: '2026-09-01', method: 'SEED', status: 'ACTIVE', seedKg: 0.5, saplings: null }],
  trees: [{ cropId: '7', crop: 'Neem', field: null, health: 'HEALTHY', trees: 12 }],
  work: [{ type: 'Weeding', month: '2026-11', entries: 6 }],
  soilTests: [{ kind: 'soil', sample: 'S1', field: null, testedOn: null, lab: 'Kisaanmitrr', values: { ph: 7.56 }, units: null, report: 'Fit for agriculture' }],
};

function links() {
  vi.stubEnv('SUPABASE_URL', 'https://s.co');
  vi.stubEnv('WORKER_JWT_SECRET', 'x'.repeat(40));
}

const zone = (id: number, name: string) => ({ id: BigInt(id), name });
const work = (id: number, activityId: number, date: string, url = `${PREFIX}w${id}.jpg`) => ({
  id: BigInt(id), url, caption: null,
  activity: { id: BigInt(activityId), activityDate: d(date), description: null, lines: [{ zone: zone(2, 'Okra Field'), activityType: { name: 'Weeding' } }] },
});
const harvest = (id: number, harvestId: number, date: string) => ({
  id: BigInt(id), url: `${PREFIX}h${id}.jpg`,
  harvest: { id: BigInt(harvestId), harvestDate: d(date), notes: null, weightKg: '4' as never, crop: zone(5, 'Guava') },
});

function answer(json: unknown, stop = 'end_turn') {
  return {
    model: 'claude-opus-5-5',
    stop_reason: stop,
    usage: { input_tokens: 20_000, output_tokens: 5_000 },
    content: [{ type: 'text', text: typeof json === 'string' ? json : JSON.stringify(json) }],
  };
}

const REVIEW = {
  headline: 'Guava pays best.',
  status: [
    { area: 'sales', level: 'good', line: '₹6,485 since Aug' },
    { area: 'water', level: 'risk', line: `Salty ${'x'.repeat(100)}` },
    { area: 'water', level: 'good', line: 'second one ignored' },
    { area: 'mood', level: 'good', line: 'not an area' },
    { area: 'soil', level: 'great', line: 'not a level' },
    'junk',
  ],
  sections: [{ title: 'Harvests', summary: 'Up.', findings: ['40 kg in Nov'] }, 'junk'],
  crops: [
    { cropId: '5', name: 'Guava', verdict: 'grow more', line: 'Best month Nov · ₹60/kg', detail: 'Sells out.' },
    { cropId: '5', name: 'Guava again', verdict: 'keep', line: 'dup', detail: '' },
    { cropId: '99', name: 'Not ours', verdict: 'keep', line: 'x', detail: '' },
    { cropId: 7, name: 'Bad id', verdict: 'keep', line: 'x', detail: '' },
    { cropId: '6', name: 'Okra', verdict: 'maybe', line: `  ${'long '.repeat(40)}`, detail: 3 },
  ],
  fields: [{ name: 'Okra Field', line: 'Weeds after rain' }],
  recommendations: [{ title: 'Sow okra in Feb', why: 'Best prices' }],
  nextSeason: [{ crop: 'Okra', when: 'Feb', where: 'Beds', why: 'Prices' }],
  dataGaps: ['Grades on every harvest'],
};

describe('farm review logic', () => {
  it('groups useful photo notes by place and month', () => {
    const ctx = (date: string, what = 'Harvest: Guava') => ({ date, what, where: null, note: null, loggedKg: null });
    const note = (health: number | null, issues: string[] = [], useful = true) => ({ useful, health, issues, soil: null, scaleKg: null, summary: 'ok' });
    const out = groupPhotoNotes(
      [
        { groupLabel: 'Guava', context: ctx('2026-11-02'), note: note(4, ['Fruit fly']) },
        { groupLabel: 'Guava', context: ctx('2026-11-09'), note: note(3, ['fruit fly', 'leaf curl']) },
        { groupLabel: 'Guava', context: ctx('2026-11-10'), note: note(null) },
        { groupLabel: 'Guava', context: ctx('2026-11-11'), note: note(5, [], false) },
        { groupLabel: 'Beds', context: ctx('2026-12-01', 'Work: Weeding'), note: note(null) },
        { groupLabel: 'Guava', context: ctx('2026-10-01'), note: note(2) },
      ],
      2,
    );
    expect(out).toEqual([
      { group: 'Beds', month: '2026-12', photos: 1, avgHealth: null, issues: [], seen: ['2026-12-01 Work: Weeding: ok'] },
      { group: 'Guava', month: '2026-10', photos: 1, avgHealth: 2, issues: [], seen: ['2026-10-01 Harvest: Guava: ok'] },
      {
        group: 'Guava', month: '2026-11', photos: 3, avgHealth: 3.5, issues: ['fruit fly (2)', 'leaf curl'],
        seen: ['2026-11-02 Harvest: Guava: ok', '2026-11-09 Harvest: Guava: ok'],
      },
    ]);
    expect(groupPhotoNotes([{ groupLabel: 'X', context: ctx('2026-11-01'), note: note(4) }])[0].seen).toHaveLength(1);
  });

  it('knows which crops a review may name', () => {
    expect([...cropIdsIn(STATS)].sort()).toEqual(['5', '6', '7']);
  });

  it('asks for the review as JSON, with the records and notes', () => {
    const req = reviewRequest('claude-opus-5-5', '2026-12-05', STATS, []);
    expect(req).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 32_000, output_config: { effort: 'high', format: { type: 'json_schema' } } });
    expect(req.messages[0].content).toContain('Today is 2026-12-05.');
    expect(req.messages[0].content).toContain('"crop":"Guava"');
    expect(req.messages[0].content).toContain('"place":"Jhalipura, Kota","state":"Rajasthan"');
    expect(req.system).toContain('establishing farm');
    expect(req.system).toContain('status: one light per area');
    expect(req.messages[0].content).toContain('"soilTests":[{"kind":"soil","sample":"S1"');
    expect(req.messages[0].content).toContain('About the farm: no notes.');
    expect(reviewRequest('m', '2026-12-05', STATS, [], 'Black clay soil.').messages[0].content).toContain('About the farm:\nBlack clay soil.\n');
    expect(reviewEstimateUsd('claude-opus-5-5')).toBeCloseTo(REVIEW_USD);
  });

  it('reads the review, keeping only crops it was sent, once each', () => {
    const body = toReview(answer(REVIEW) as never, new Set(['5', '6']));
    expect(body?.headline).toBe('Guava pays best.');
    expect(body?.status.map((l) => [l.area, l.level])).toEqual([['water', 'risk'], ['sales', 'good']]);
    expect(body?.status[0].line).toHaveLength(80);
    expect(body?.sections).toEqual([{ title: 'Harvests', summary: 'Up.', findings: ['40 kg in Nov'] }]);
    expect(body?.crops.map((c) => [c.cropId, c.verdict])).toEqual([['5', 'grow more'], ['6', 'too early']]);
    expect(body?.crops[1].line).toHaveLength(120);
    expect(body?.crops[1].line.endsWith('…')).toBe(true);
    expect(body?.crops[1].detail).toBe('');
    expect(body?.fields).toEqual([{ name: 'Okra Field', line: 'Weeds after rain' }]);
    expect(body?.recommendations).toHaveLength(1);
    expect(body?.nextSeason).toHaveLength(1);
    expect(body?.dataGaps).toEqual(['Grades on every harvest']);

    const bare = toReview(answer({ headline: 'h', sections: 'x', crops: null, fields: 1, recommendations: [], nextSeason: [], dataGaps: 'x' }) as never, new Set());
    expect(bare).toEqual({ headline: 'h', status: [], sections: [], crops: [], fields: [], recommendations: [], nextSeason: [], dataGaps: [] });
    expect(toReview(answer({ sections: [] }) as never, new Set())).toBeNull();
    expect(toReview(answer('5') as never, new Set())).toBeNull();
    expect(toReview(answer(REVIEW, 'max_tokens') as never, new Set())).toBeNull();
  });
});

describe('farmReviewConfig', () => {
  it('is off without farms or a key', () => {
    expect(farmReviewConfig({})).toBeNull();
    expect(farmReviewConfig({ FARM_REVIEW_FARMS: 'kovana' })).toBeNull();
  });

  it('reads the settings, with defaults', () => {
    expect(farmReviewConfig({ FARM_REVIEW_FARMS: ' Kovana , ', ANTHROPIC_API_KEY: 'k', VERCEL_PROJECT_PRODUCTION_URL: 'api.x' })).toEqual({
      farms: ['kovana'], model: 'claude-opus-5-5', monthlyUsd: 1.5, perEntry: 1, apiOrigin: 'https://api.x', context: {},
    });
    expect(
      farmReviewConfig({
        FARM_REVIEW_FARMS: 'a', ANTHROPIC_API_KEY: 'k', FARM_REVIEW_MODEL: 'claude-sonnet-5-5', FARM_REVIEW_MONTHLY_USD: '3',
        FARM_REVIEW_PER_ENTRY: '0', FARM_HEALTH_API_ORIGIN: 'https://o.x/',
        FARM_REVIEW_CONTEXT: JSON.stringify({ ' A ': ' Kota, black soil ', b: '  ', c: 5 }),
      }),
    ).toEqual({ farms: ['a'], model: 'claude-sonnet-5-5', monthlyUsd: 3, perEntry: 1, apiOrigin: 'https://o.x', context: { a: 'Kota, black soil' } });
    const ctx = (v: string) => farmReviewConfig({ FARM_REVIEW_FARMS: 'a', ANTHROPIC_API_KEY: 'k', FARM_REVIEW_CONTEXT: v })?.context;
    expect(ctx('not json')).toEqual({});
    expect(ctx('["x"]')).toEqual({});
    expect(ctx('null')).toEqual({});
    expect(farmReviewConfig({ FARM_REVIEW_FARMS: 'a', ANTHROPIC_API_KEY: 'k' })?.apiOrigin).toBeNull();
  });
});

function makeRepo() {
  return {
    farmsBySlug: vi.fn(async (..._a: unknown[]) => [{ id: FARM, slug: 'kovana' }]),
    notedPhotos: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    doneNotes: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    spentSince: vi.fn(async (..._a: unknown[]) => 0),
    pendingReviews: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    reviewSince: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    latestDone: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    addReview: vi.fn(async (..._a: unknown[]) => ({})),
    finishReview: vi.fn(async (..._a: unknown[]) => ({})),
    stats: vi.fn(async (..._a: unknown[]) => STATS),
  };
}

function make() {
  const repo = makeRepo();
  const healthRepo = {
    candidates: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => [[], [], []]),
    addNotes: vi.fn(async (..._a: unknown[]) => ({ count: 0 })),
  };
  const health = { collect: vi.fn(async () => 0) };
  const ai = { leftSince: vi.fn(async (..._a: unknown[]) => 100) };
  const claude = {
    submitBatch: vi.fn(async (..._a: unknown[]) => 'batch_1'),
    batchAnswers: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
  };
  const svc = new FarmReviewService(
    repo as unknown as FarmReviewRepository,
    healthRepo as unknown as FarmHealthRepository,
    health as unknown as FarmHealthService,
    claude as unknown as ClaudeClient,
    ai as unknown as AiSpend,
  );
  return { svc, repo, healthRepo, health, claude, ai };
}

describe('FarmReviewService.run', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    s = make();
    links();
  });

  it('does nothing when switched off', async () => {
    vi.stubEnv('FARM_REVIEW_FARMS', '');
    expect(await s.svc.run()).toEqual({ enabled: false, photoAnswersSaved: 0, reviewsSaved: 0, farms: [], budgetLeftUsd: 0 });
    expect(s.health.collect).not.toHaveBeenCalled();
  });

  it('first sends every photo not yet looked at, one per entry by default, newest first', async () => {
    s.repo.notedPhotos.mockResolvedValueOnce([{ kind: 'work', photoId: 1n, status: 'done' }]);
    s.healthRepo.candidates.mockResolvedValueOnce([
      [
        work(1, 1, '2026-11-01'),
        work(2, 1, '2026-11-01'), // entry 1 already has a note
        work(3, 2, '2026-11-02'),
        work(4, 2, '2026-11-02'), // one per entry
        work(5, 3, '2026-11-03', 'https://elsewhere.com/x.jpg'), // not our storage
        work(6, 4, '2026-12-25'), // dated ahead
      ],
      [harvest(10, 20, '2026-11-20')],
      [],
    ]);
    const out = await s.svc.run({}, NOW, cfg);
    expect(s.healthRepo.candidates).toHaveBeenCalledWith(FARM, d('2000-01-01'), d('2100-01-01'));
    expect(s.repo.spentSince).toHaveBeenCalledWith(d('2026-12-01'));
    const reqs = s.claude.submitBatch.mock.calls[0][0] as { customId: string; params: { model: string } }[];
    expect(reqs.map((r) => r.customId)).toEqual(['harvest-10', 'work-4']);
    expect(reqs[0].params.model).toBe('claude-opus-5-5');
    const rows = s.healthRepo.addNotes.mock.calls[0][0] as { purpose: string; weekStart: Date; costUsd: number }[];
    expect(rows[0]).toMatchObject({ purpose: 'review', weekStart: d('2026-11-16'), batchId: 'batch_1' });
    expect(rows[0].costUsd).toBeCloseTo(PHOTO_USD);
    expect(out).toMatchObject({ enabled: true, farms: [{ slug: 'kovana', step: 'photos sent', photos: 2 }] });
    expect(out.budgetLeftUsd).toBeCloseTo(1.5 - 2 * PHOTO_USD);
    expect(s.claude.submitBatch).toHaveBeenCalledTimes(1);
  });

  it('a run by hand may look at more photos per entry and spend more (never past the limit)', async () => {
    s.healthRepo.candidates.mockResolvedValueOnce([[work(3, 2, '2026-11-02'), work(4, 2, '2026-11-02')], [], []]);
    const out = await s.svc.run({ maxUsd: 500, perEntry: 3 }, NOW, cfg);
    expect(s.repo.spentSince).not.toHaveBeenCalled();
    expect(s.claude.submitBatch.mock.calls[0][0]).toHaveLength(2);
    expect(out.budgetLeftUsd).toBeCloseTo(MAX_RUN_USD - 2 * PHOTO_USD);
  });

  it('even a run by hand stops at the overall cap on all Claude features', async () => {
    s.healthRepo.candidates.mockResolvedValueOnce([[work(3, 2, '2026-11-02'), work(4, 3, '2026-11-03'), work(5, 4, '2026-11-04')], [], []]);
    s.ai.leftSince.mockResolvedValueOnce(0.015);
    await s.svc.run({ maxUsd: 30 }, NOW, cfg);
    expect(s.ai.leftSince).toHaveBeenCalledWith(d('2026-12-01'));
    expect(s.claude.submitBatch.mock.calls[0][0]).toHaveLength(2);
  });

  it('stops where the budget ends, and says so when not even one photo fits', async () => {
    s.healthRepo.candidates.mockResolvedValue([[work(3, 2, '2026-11-02'), work(4, 3, '2026-11-03'), work(5, 4, '2026-11-04')], [], []]);
    await s.svc.run({ maxUsd: 0.015 }, NOW, cfg);
    expect(s.claude.submitBatch.mock.calls[0][0]).toHaveLength(2);

    const out = await s.svc.run({ maxUsd: -1 }, NOW, cfg);
    expect(out.farms).toEqual([{ slug: 'kovana', step: 'over budget' }]);
    expect(s.claude.submitBatch).toHaveBeenCalledTimes(1);
  });

  it('sends no photos without photo links or an API address', async () => {
    s.healthRepo.candidates.mockResolvedValue([[work(3, 2, '2026-11-02')], [], []]);
    await s.svc.run({}, NOW, { ...cfg, apiOrigin: null });
    vi.stubEnv('WORKER_JWT_SECRET', '');
    await s.svc.run({}, NOW, cfg);
    expect(s.healthRepo.candidates).not.toHaveBeenCalled();
    // …and goes on to the review instead.
    expect(s.claude.submitBatch.mock.calls.map((c) => (c[0] as { customId: string }[])[0].customId)).toEqual([`review-${FARM}`, `review-${FARM}`]);
  });

  it('waits while photo answers or the review are still coming', async () => {
    s.repo.reviewSince.mockResolvedValueOnce({ id: 1n, status: 'pending' });
    expect((await s.svc.run({}, NOW, cfg)).farms[0].step).toBe('waiting');
    s.repo.notedPhotos.mockResolvedValueOnce([{ kind: 'work', photoId: 1n, status: 'pending' }]);
    expect((await s.svc.run({}, NOW, cfg)).farms[0].step).toBe('waiting');
    expect(s.claude.submitBatch).not.toHaveBeenCalled();
  });

  it('does nothing more once the month has a review, unless forced', async () => {
    s.repo.reviewSince.mockResolvedValueOnce({ id: 1n, status: 'done' });
    expect((await s.svc.run({}, NOW, cfg)).farms[0].step).toBe('up to date');
    expect(s.repo.reviewSince).toHaveBeenLastCalledWith(FARM, d('2026-12-01'));
    await s.svc.run({ force: true }, NOW, cfg);
    expect(s.repo.reviewSince).toHaveBeenLastCalledWith(FARM, d('2026-12-05'));
  });

  it('then sends the review: records as totals and photo notes by place and month', async () => {
    s.repo.doneNotes.mockResolvedValueOnce([
      { groupLabel: 'Guava', context: { date: '2026-11-02', what: 'Harvest: Guava', where: null, note: null, loggedKg: 4 }, note: { useful: true, health: 4, issues: [], soil: null, scaleKg: null, summary: 'Ripe fruit' } },
    ]);
    const out = await s.svc.run({}, NOW, cfg);
    const [req] = s.claude.submitBatch.mock.calls[0][0] as { customId: string; params: { messages: { content: string }[] } }[];
    expect(req.customId).toBe(`review-${FARM}`);
    expect(req.params.messages[0].content).toContain('"group":"Guava","month":"2026-11","photos":1,"avgHealth":4');
    expect(req.params.messages[0].content).toContain('About the farm:\nBlack clay soil.');
    expect(s.repo.addReview).toHaveBeenCalledWith({ farmId: FARM, day: d('2026-12-05'), batchId: 'batch_1', photos: 1, model: 'claude-opus-5-5', costUsd: expect.closeTo(REVIEW_USD) });
    expect(out.farms[0].step).toBe('review sent');
    expect(out.budgetLeftUsd).toBeCloseTo(1.5 - REVIEW_USD);
  });

  it('does not send the review over budget', async () => {
    s.repo.spentSince.mockResolvedValueOnce(1.2);
    expect((await s.svc.run({}, NOW, cfg)).farms[0].step).toBe('over budget');
    expect(s.claude.submitBatch).not.toHaveBeenCalled();
  });

  it('saves a finished review, and marks an unreadable one failed', async () => {
    s.repo.reviewSince.mockResolvedValue({ id: 9n, status: 'done' });
    s.repo.pendingReviews.mockResolvedValue([
      { id: 1n, farmId: FARM, batchId: 'b1' },
      { id: 2n, farmId: FARM, batchId: 'b2' },
      { id: 3n, farmId: FARM, batchId: 'b3' },
      { id: 4n, farmId: FARM, batchId: 'b4' },
      { id: 5n, farmId: FARM, batchId: 'b5' },
    ]);
    s.claude.batchAnswers
      .mockResolvedValueOnce([{ customId: 'review-x', message: answer(REVIEW) }])
      .mockResolvedValueOnce([{ customId: 'review-x', message: answer('nope') }])
      .mockResolvedValueOnce([{ customId: 'review-x', message: null }])
      .mockResolvedValueOnce(null) // still running
      .mockRejectedValueOnce(new Error('down'));
    s.health.collect.mockResolvedValueOnce(3);
    const out = await s.svc.run({}, NOW, cfg);
    expect(out).toMatchObject({ photoAnswersSaved: 3, reviewsSaved: 1 });
    const [id, data] = s.repo.finishReview.mock.calls[0] as [bigint, { status: string; report: { crops: { cropId: string }[] }; costUsd: number }];
    expect(id).toBe(1n);
    expect(data.status).toBe('done');
    expect(data.report.crops.map((c) => c.cropId)).toEqual(['5', '6']);
    expect(data.costUsd).toBeCloseTo((20_000 * 4 + 5_000 * 20) / 1e6 / 2);
    expect(s.repo.finishReview.mock.calls[1]).toEqual([2n, { status: 'failed', report: undefined, costUsd: expect.any(Number) }]);
    expect(s.repo.finishReview.mock.calls[2]).toEqual([3n, { status: 'failed', report: undefined, costUsd: 0 }]);
    expect(s.repo.finishReview).toHaveBeenCalledTimes(3);
  });

  it('keeps going for other farms when one fails', async () => {
    s.repo.farmsBySlug.mockResolvedValueOnce([{ id: FARM, slug: 'kovana' }, { id: 'f2', slug: 'other' }]);
    s.repo.reviewSince.mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce({ id: 1n, status: 'done' });
    expect((await s.svc.run({}, NOW, cfg)).farms).toEqual([{ slug: 'kovana', step: 'error' }, { slug: 'other', step: 'up to date' }]);
  });

  it('works with the defaults (now, settings from the environment)', async () => {
    vi.stubEnv('FARM_REVIEW_FARMS', 'kovana');
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    s.repo.reviewSince.mockResolvedValueOnce({ id: 1n, status: 'done' });
    expect((await s.svc.run()).enabled).toBe(true);
  });
});

describe('FarmReviewService.view', () => {
  it('shows the latest review and whether reviews are on', async () => {
    const s = make();
    const ctx = { farmId: FARM } as FarmContext;
    expect(await s.svc.view(ctx, cfg)).toEqual({ on: true, review: null });
    // An older review has no lights and no filed copy.
    s.repo.latestDone.mockResolvedValueOnce({ id: 1n, report: { headline: 'h' }, photos: 3, createdAt: d('2026-12-06'), document: null });
    expect(await s.svc.view(ctx, null)).toEqual({
      on: false,
      review: { id: 1n, createdAt: d('2026-12-06'), photos: 3, documentUrl: null, headline: 'h', status: [] },
    });
    const lights = [{ area: 'water', level: 'risk', line: 'Salty' }];
    s.repo.latestDone.mockResolvedValueOnce({ id: 2n, report: { headline: 'h', status: lights }, photos: 3, createdAt: d('2026-12-06'), document: { url: 'https://s/doc.pdf' } });
    expect((await s.svc.view(ctx, null)).review).toMatchObject({ id: 2n, documentUrl: 'https://s/doc.pdf', status: lights });
    vi.stubEnv('FARM_REVIEW_FARMS', '');
    expect((await s.svc.view(ctx)).on).toBe(false);
  });
});

describe('FarmReviewRepository', () => {
  let prisma: ReturnType<typeof mockPrisma>;
  let repo: FarmReviewRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new FarmReviewRepository(prisma as unknown as PrismaService);
  });

  it('reads farms, notes and reviews', async () => {
    await repo.farmsBySlug(['kovana']);
    expect(prisma.farm.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: { in: ['kovana'] }, isActive: true } }));
    await repo.notedPhotos(FARM);
    expect(prisma.photoNote.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: FARM } }));
    await repo.doneNotes(FARM);
    expect(prisma.photoNote.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: FARM, status: 'done' } }));
    await repo.pendingReviews();
    expect(prisma.farmHealthReport.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { kind: 'monthly', status: 'pending', batchId: { not: null } } }));
    await repo.reviewSince(FARM, d('2026-12-01'));
    expect(prisma.farmHealthReport.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: FARM, kind: 'monthly', status: { in: ['pending', 'done'] }, createdAt: { gte: d('2026-12-01') } } }));
    await repo.latestDone(FARM);
    expect(prisma.farmHealthReport.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: FARM, kind: 'monthly', status: 'done' } }));
  });

  it('saves reviews', async () => {
    await repo.addReview({ farmId: FARM, day: d('2026-12-05'), batchId: 'b', photos: 2, model: 'm', costUsd: 0.4 });
    const row = { farmId: FARM, batchId: 'b', photos: 2, model: 'm', costUsd: 0.4, status: 'pending', report: Prisma.DbNull };
    expect(prisma.farmHealthReport.upsert).toHaveBeenCalledWith({
      where: { farmId_kind_periodStart: { farmId: FARM, kind: 'monthly', periodStart: d('2026-12-05') } },
      create: { ...row, kind: 'monthly', periodStart: d('2026-12-05') },
      update: row,
    });
    await repo.finishReview(1n, { status: 'failed', costUsd: 0 });
    expect(prisma.farmHealthReport.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { status: 'failed', costUsd: 0 } });
  });

  it('adds up the review\'s spend for the month', async () => {
    prisma.photoNote.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '0.5' } }).mockResolvedValueOnce({ _sum: { costUsd: null } });
    prisma.farmHealthReport.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '0.25' } }).mockResolvedValueOnce({ _sum: { costUsd: null } });
    expect(await repo.spentSince(d('2026-12-01'))).toBe(0.75);
    expect(await repo.spentSince(d('2026-12-01'))).toBe(0);
    expect(prisma.photoNote.aggregate).toHaveBeenCalledWith({ where: { purpose: 'review', createdAt: { gte: d('2026-12-01') } }, _sum: { costUsd: true } });
    expect(prisma.farmHealthReport.aggregate).toHaveBeenCalledWith({ where: { kind: 'monthly', createdAt: { gte: d('2026-12-01') } }, _sum: { costUsd: true } });
  });

  it('reads the records as totals, with where the farm is', async () => {
    prisma.farm.findUnique.mockResolvedValueOnce(PROFILE).mockResolvedValueOnce(null);
    prisma.soilTest.findMany
      .mockResolvedValueOnce([
        { kind: 'soil', sample: 'S1', testedOn: null, lab: 'Kisaanmitrr', values: { ph: 7.56 }, units: null, report: 'Fit for agriculture', zone: null },
        { kind: 'water', sample: 'S2', testedOn: d('2026-11-20'), lab: null, values: { ph: 7.5 }, units: 'ppm', report: null, zone: { name: 'Beds' } },
      ])
      .mockResolvedValueOnce([]);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ from: '2026-02-17', to: '2026-12-05' }])
      .mockResolvedValueOnce(STATS.harvests)
      .mockResolvedValueOnce(STATS.sales)
      .mockResolvedValueOnce(STATS.plantings)
      .mockResolvedValueOnce(STATS.trees)
      .mockResolvedValueOnce(STATS.work);
    expect(await repo.stats(FARM)).toEqual({
      ...STATS,
      soilTests: [...STATS.soilTests, { kind: 'water', sample: 'S2', field: 'Beds', testedOn: '2026-11-20', lab: null, values: { ph: 7.5 }, units: 'ppm', report: null }],
    });
    expect(prisma.soilTest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: FARM } }));
    prisma.$queryRaw.mockResolvedValue([]);
    expect(prisma.farm.findUnique).toHaveBeenCalledWith({ where: { id: FARM }, select: { place: true, state: true, country: true, area: true, areaUnit: true } });
    expect(await repo.stats(FARM)).toEqual({ farm: { place: null, state: null, country: null, area: null, areaUnit: null }, from: null, to: null, harvests: [], sales: [], plantings: [], trees: [], work: [], soilTests: [] });
  });
});

describe('farm review endpoints', () => {
  it('Owners and Managers read it; the cron needs the secret', async () => {
    const svc = { view: vi.fn(async () => 'v'), run: vi.fn(async () => 'ran') };
    const member = { farmId: FARM } as FarmContext;
    expect(await new FarmReviewController(svc as never).view(member)).toBe('v');
    expect(svc.view).toHaveBeenCalledWith(member);

    const cron = new FarmHealthCronController({} as never, svc as never);
    expect(() => cron.runReview('Bearer s', {})).toThrow(NotFoundException);
    vi.stubEnv('CRON_SECRET', 'sekret');
    expect(() => cron.runReview('Bearer wrong!', {})).toThrow(UnauthorizedException);
    expect(await cron.runReview('Bearer sekret', { maxUsd: 30, perEntry: 3, force: '1' })).toBe('ran');
    expect(svc.run).toHaveBeenLastCalledWith({ maxUsd: 30, perEntry: 3, force: true });
    await cron.runReview('Bearer sekret', {});
    expect(svc.run).toHaveBeenLastCalledWith({ maxUsd: undefined, perEntry: undefined, force: false });
  });

  it('checks what a run by hand may change', async () => {
    expect((await check(FarmReviewRunDto, { maxUsd: '30', perEntry: '3', force: '1' })).instance).toMatchObject({ maxUsd: 30, perEntry: 3 });
    expect((await check(FarmReviewRunDto, { maxUsd: '41', perEntry: '0', force: 'yes' })).properties).toEqual(['maxUsd', 'perEntry', 'force']);
    expect((await check(FarmReviewRunDto, {})).errors).toHaveLength(0);
  });
});
