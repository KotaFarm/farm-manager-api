import type { AiSpend } from '../../../src/common/ai/ai-spend';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import {
  FarmHealthController,
  FarmHealthCronController,
  cronAllowed,
} from '../../../src/modules/farm-health/farm-health.controller';
import { FarmHealthRepository } from '../../../src/modules/farm-health/farm-health.repository';
import { FarmHealthService, signedImageUrl } from '../../../src/modules/farm-health/farm-health.service';
import { FarmHealthQueryDto } from '../../../src/modules/farm-health/dto/farm-health.dto';
import type { FarmHealthConfig } from '../../../src/modules/farm-health/farm-health.config';
import { photoLinkConfig } from '../../../src/common/http/photo-links';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';
import { NOT_VIDEO } from '../../../src/common/utils/videos';

const FARM = '11111111-2222-3333-4444-555555555555';
const PREFIX = `https://s.co/storage/v1/object/public/farm-photos/${FARM}/`;
const cfg: FarmHealthConfig = {
  farms: ['kovana'], model: 'claude-sonnet-5-5', monthlyUsd: 2, perGroup: 2, perWeek: 30, apiOrigin: 'https://api.x',
};
// Monday 7 Dec 2026, 06:00 India time.
const MONDAY = Date.parse('2026-12-07T00:30:00Z');
const TUESDAY = MONDAY + 86_400_000;
const d = (s: string) => new Date(s);

function links() {
  vi.stubEnv('SUPABASE_URL', 'https://s.co');
  vi.stubEnv('WORKER_JWT_SECRET', 'x'.repeat(40));
}

const zone = (id: number, name: string) => ({ id: BigInt(id), name });
const work = (id: number, activityId: number, date: string, lines: { zone: ReturnType<typeof zone> | null; type: string }[], caption: string | null = null, url = `${PREFIX}w${id}.jpg`) => ({
  id: BigInt(id), url, caption,
  activity: {
    id: BigInt(activityId), activityDate: d(date), description: activityId === 1 ? '  Weeded okra  ' : null,
    lines: lines.map((l) => ({ zone: l.zone, activityType: { name: l.type } })),
  },
});
const harvest = (id: number, harvestId: number, date: string) => ({
  id: BigInt(id), url: `${PREFIX}h${id}.jpg`,
  harvest: { id: BigInt(harvestId), harvestDate: d(date), notes: 'x'.repeat(250), weightKg: '17' as never, crop: zone(5, 'Guava') },
});
const planting = (id: number, z: ReturnType<typeof zone> | null) => ({
  id: BigInt(id), url: `${PREFIX}p${id}.jpg`, caption: null, treeCheck: null,
  planting: { id: BigInt(id + 100), sowDate: d('2026-12-02'), notes: null, crop: zone(6, 'Okra'), zone: z },
});
const treeCheck = (id: number, z: ReturnType<typeof zone> | null) => ({
  id: BigInt(id), url: `${PREFIX}t${id}.jpg`, caption: null, planting: null,
  treeCheck: { id: BigInt(id + 100), checkDate: d('2026-12-03'), notes: ' leaves ok ', tree: { tag: 'S-001', crop: zone(7, 'Neem'), zone: z } },
});

function makeRepo() {
  return {
    farmsBySlug: vi.fn(async (..._a: unknown[]) => [{ id: FARM, slug: 'kovana' }]),
    candidates: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => [[], [], []]),
    notesSince: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    pendingBatches: vi.fn(async (..._a: unknown[]): Promise<string[]> => []),
    addNotes: vi.fn(async (..._a: unknown[]) => ({ count: 0 })),
    finishNote: vi.fn(async (..._a: unknown[]) => ({ count: 1 })),
    failBatch: vi.fn(async (..._a: unknown[]) => ({ count: 0 })),
    spentSince: vi.fn(async (..._a: unknown[]) => 0),
    weekNotes: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    report: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    latestReport: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    reportWeeks: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
    saveReport: vi.fn(async (..._a: unknown[]) => ({})),
  };
}

function makeClaude() {
  return {
    submitBatch: vi.fn(async (..._a: unknown[]) => 'batch_1'),
    batchAnswers: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    ask: vi.fn(async (..._a: unknown[]): Promise<unknown> => answer({ overall: 'Fine', groups: [] }, 2000, 300)),
  };
}

function answer(json: unknown, inTokens = 1000, outTokens = 100, stop = 'end_turn') {
  return {
    model: 'claude-sonnet-5-5',
    stop_reason: stop,
    usage: { input_tokens: inTokens, output_tokens: outTokens },
    content: [{ type: 'text', text: JSON.stringify(json) }],
  };
}

function make() {
  const repo = makeRepo();
  const claude = makeClaude();
  const ai = { leftSince: vi.fn(async (..._a: unknown[]) => 100) };
  const svc = new FarmHealthService(repo as unknown as FarmHealthRepository, claude as unknown as ClaudeClient, ai as unknown as AiSpend);
  return { svc, repo, claude, ai };
}

describe('FarmHealthService.runDaily', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    s = make();
    links();
  });

  it('does nothing when switched off', async () => {
    vi.stubEnv('FARM_HEALTH_FARMS', '');
    expect(await s.svc.runDaily()).toEqual({ enabled: false, answersSaved: 0, photosSent: 0, reports: 0, spentThisMonthUsd: 0 });
    expect(s.repo.pendingBatches).not.toHaveBeenCalled();
  });

  it('sends one photo per entry, at most perGroup per zone a week, in one batch', async () => {
    const okra = zone(2, 'Okra Field');
    s.repo.candidates.mockResolvedValueOnce([
      [
        work(1, 1, '2026-12-05', [{ zone: okra, type: 'Weeding' }, { zone: okra, type: 'Irrigation' }]),
        work(2, 1, '2026-12-05', [{ zone: okra, type: 'Weeding' }, { zone: okra, type: 'Irrigation' }]), // same entry
        work(3, 2, '2026-12-04', [{ zone: okra, type: 'Weeding' }]),
        work(4, 3, '2026-12-03', [{ zone: okra, type: 'Weeding' }]), // okra full (perGroup 2)
        work(5, 4, '2026-12-06', [], 'Mango Orchard'),
        work(6, 5, '2026-12-06', [{ zone: null, type: 'Weeding' }]),
        work(7, 6, '2026-12-06', [], null, 'https://elsewhere.com/x.jpg'), // not our storage
      ],
      [harvest(10, 20, '2026-12-06'), harvest(11, 21, '2026-11-25')],
      [planting(30, zone(3, 'Beds')), planting(31, null), treeCheck(32, null), treeCheck(33, zone(4, 'Forest'))],
    ]);
    s.repo.notesSince.mockResolvedValueOnce([{ kind: 'harvest', photoId: 11n, weekStart: d('2026-11-23'), groupKey: 'crop:5', status: 'done' }]);

    const out = await s.svc.runDaily(MONDAY, cfg);
    expect(s.repo.candidates).toHaveBeenCalledWith(FARM, d('2026-11-30'), d('2026-12-07'));
    const reqs = s.claude.submitBatch.mock.calls[0][0] as { customId: string; params: { messages: { content: { source?: { url: string }; text?: string }[] }[] } }[];
    expect(reqs.map((r) => r.customId)).toEqual([
      'harvest-10', 'work-6', 'work-5', 'work-2', 'work-3', 'record-33', 'record-32', 'record-31', 'record-30',
    ]);
    const first = reqs[2].params.messages[0].content;
    expect(first[0].source?.url).toMatch(/^https:\/\/api\.x\/v1\/photos\?p=.*w5\.jpg&e=\d+&s=[\w-]+&w=1024$/);
    expect(first[1].text).toBe('Date: 2026-12-06\nPhoto update\nWhere: Mango Orchard');

    const rows = s.repo.addNotes.mock.calls[0][0] as { photoId: bigint; groupKey: string; groupLabel: string; weekStart: Date; context: { what: string; where: string | null; note: string | null; loggedKg: number | null }; batchId: string; costUsd: number }[];
    const by = (id: bigint) => rows.find((r) => r.photoId === id)!;
    expect(by(5n)).toMatchObject({ groupKey: 'place:mango orchard', groupLabel: 'Mango Orchard', batchId: 'batch_1', weekStart: d('2026-11-30') });
    expect(by(6n)).toMatchObject({ groupKey: 'farm', groupLabel: 'Whole farm', context: { what: 'Work: Weeding', where: null } });
    expect(by(2n)).toMatchObject({ groupKey: 'zone:2', context: { what: 'Work: Weeding, Irrigation', where: 'Okra Field', note: 'Weeded okra' } });
    expect(by(10n)).toMatchObject({ groupKey: 'crop:5', context: { what: 'Harvest: Guava', loggedKg: 17 } });
    expect(by(10n).context.note).toHaveLength(201);
    expect(by(30n)).toMatchObject({ groupKey: 'zone:3', context: { what: 'Planting: Okra', where: 'Beds', note: null } });
    expect(by(31n)).toMatchObject({ groupKey: 'crop:6', groupLabel: 'Okra' });
    expect(by(32n)).toMatchObject({ groupKey: 'crop:7', context: { what: 'Tree check: S-001 Neem', where: null, note: 'leaves ok' } });
    expect(by(33n)).toMatchObject({ groupKey: 'zone:4' });
    expect(rows[0].costUsd).toBeCloseTo(0.0036);
    expect(out).toEqual({ enabled: true, answersSaved: 0, photosSent: 9, reports: 0, spentThisMonthUsd: 0.0324 });
  });

  it('stops at the farm\'s weekly limit and the monthly dollar cap', async () => {
    const many = Array.from({ length: 10 }, (_, i) => work(100 + i, 100 + i, '2026-12-06', [], `Place ${i}`));
    s.repo.candidates.mockResolvedValue([many, [], []]);
    s.repo.notesSince.mockResolvedValueOnce([{ kind: 'work', photoId: 1n, weekStart: d('2026-11-30'), groupKey: 'farm', status: 'done' }]);
    await s.svc.runDaily(MONDAY, { ...cfg, perWeek: 4 });
    expect(s.claude.submitBatch.mock.calls[0][0]).toHaveLength(3);

    s.repo.spentSince.mockResolvedValueOnce(1.99);
    await s.svc.runDaily(MONDAY, cfg);
    expect(s.claude.submitBatch.mock.calls[1][0]).toHaveLength(2); // $0.01 left / $0.0036

    s.repo.spentSince.mockResolvedValueOnce(2);
    expect((await s.svc.runDaily(MONDAY, cfg)).photosSent).toBe(0);
    expect(s.claude.submitBatch).toHaveBeenCalledTimes(2);
  });

  it('never goes past the overall cap on all Claude features', async () => {
    const many = Array.from({ length: 10 }, (_, i) => work(100 + i, 100 + i, '2026-12-06', [], `Place ${i}`));
    s.repo.candidates.mockResolvedValue([many, [], []]);
    s.repo.spentSince.mockResolvedValueOnce(0.5);
    s.ai.leftSince.mockResolvedValueOnce(0.008);
    const out = await s.svc.runDaily(MONDAY, cfg);
    expect(s.ai.leftSince).toHaveBeenCalledWith(d('2026-12-01'));
    expect(s.claude.submitBatch.mock.calls[0][0]).toHaveLength(2); // $0.008 left overall / $0.0036
    expect(out.spentThisMonthUsd).toBe(0.5072);
  });

  it('sends nothing without photo links or an API address', async () => {
    s.repo.candidates.mockResolvedValue([[work(1, 1, '2026-12-06', [])], [], []]);
    expect((await s.svc.runDaily(MONDAY, { ...cfg, apiOrigin: null })).photosSent).toBe(0);
    vi.stubEnv('WORKER_JWT_SECRET', '');
    expect((await s.svc.runDaily(MONDAY, cfg)).photosSent).toBe(0);
    expect(s.repo.candidates).not.toHaveBeenCalled();
  });

  it('saves answers from ended batches and frees what never came', async () => {
    s.repo.pendingBatches.mockResolvedValueOnce(['b_running', 'b_done', 'b_broken']);
    s.claude.batchAnswers.mockImplementation(async (id: unknown) => {
      if (id === 'b_running') return null;
      if (id === 'b_broken') throw new Error('network');
      return [
        { customId: 'harvest-10', message: answer({ useful: true, health: 4, issues: [], soil: null, scaleKg: 16.9, summary: 'Ripe guava' }, 1400, 80) },
        { customId: 'work-5', message: answer('nonsense') },
        { customId: 'record-3', message: null },
      ];
    });
    const out = await s.svc.runDaily(MONDAY, cfg);
    expect(out.answersSaved).toBe(1);
    expect(s.repo.finishNote).toHaveBeenCalledWith('b_done', 'harvest', 10n, {
      status: 'done', note: { useful: true, health: 4, issues: [], soil: null, scaleKg: 16.9, summary: 'Ripe guava' }, costUsd: 0.0018,
    });
    expect(s.repo.finishNote).toHaveBeenCalledWith('b_done', 'work', 5n, { status: 'failed', note: undefined, costUsd: 0.0015 });
    expect(s.repo.finishNote).toHaveBeenCalledWith('b_done', 'record', 3n, { status: 'failed', note: undefined, costUsd: 0 });
    expect(s.repo.failBatch).toHaveBeenCalledTimes(1);
    expect(s.repo.failBatch).toHaveBeenCalledWith('b_done');
  });
});

describe('FarmHealthService weekly report', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    s = make();
    links();
  });

  const ctx = (what: string, loggedKg: number | null = null) => ({ date: '2026-12-02', what, where: null, note: null, loggedKg });
  const seen = (over: Record<string, unknown> = {}) => ({ useful: true, health: 4, issues: [], soil: null, scaleKg: null, summary: 'Fine', ...over });
  const row = (key: string, label: string, i: number, status = 'done', note: unknown = seen(), context = ctx(`Work ${i}`)) => ({
    status, groupKey: key, groupLabel: label, url: `${PREFIX}${i}.jpg`, context, note,
  });

  it('skips weeks already written or without photos', async () => {
    s.repo.report.mockResolvedValueOnce({ id: 1n });
    s.repo.weekNotes.mockResolvedValueOnce([row('farm', 'Whole farm', 1)]);
    expect((await s.svc.runDaily(MONDAY, cfg)).reports).toBe(0);
    expect((await s.svc.runDaily(MONDAY, cfg)).reports).toBe(0);
    expect(s.claude.ask).not.toHaveBeenCalled();
  });

  it('waits on Monday for answers still coming, then writes on Tuesday', async () => {
    s.repo.weekNotes.mockResolvedValue([row('farm', 'Whole farm', 1), row('farm', 'Whole farm', 2, 'pending', null)]);
    expect((await s.svc.runDaily(MONDAY, cfg)).reports).toBe(0);
    expect((await s.svc.runDaily(TUESDAY, cfg)).reports).toBe(1);
    expect(s.claude.ask).toHaveBeenCalledTimes(1);
  });

  it('writes a report without Claude when no photo showed anything', async () => {
    s.repo.weekNotes.mockResolvedValueOnce([row('farm', 'Whole farm', 1, 'failed', null), row('farm', 'Whole farm', 2, 'done', seen({ useful: false }))]);
    await s.svc.runDaily(MONDAY, cfg);
    expect(s.claude.ask).not.toHaveBeenCalled();
    expect(s.repo.saveReport).toHaveBeenCalledWith(expect.objectContaining({ weekStart: d('2026-11-30'), photos: 2, costUsd: 0, report: expect.objectContaining({ groups: [] }) }));
  });

  it('groups notes, compares with last week, adds photos and scale mismatches', async () => {
    s.repo.weekNotes.mockResolvedValueOnce([
      row('crop:5', 'Guava', 1, 'done', seen({ scaleKg: 12 }), ctx('Harvest: Guava', 17)),
      row('zone:2', 'Okra Field', 2),
      ...[3, 4, 5].map((i) => row('crop:5', 'Guava', i, 'done', seen(), ctx('Harvest: Guava', 2))),
    ]);
    s.repo.report.mockImplementation(async (_f: unknown, week: unknown) =>
      (week as Date).getTime() === d('2026-11-23').getTime()
        ? { report: { groups: [{ key: 'crop:5', verdict: 'attention', summary: 'Specks' }] } }
        : null);
    s.claude.ask.mockResolvedValueOnce(answer({
      overall: 'Better',
      groups: [{ key: 'crop:5', verdict: 'improving', summary: 'Fewer specks', checks: ['Traps'] }, { key: 'zone:2', verdict: 'new', summary: 'Young', checks: [] }],
    }, 5000, 600));
    const out = await s.svc.runDaily(MONDAY, cfg);
    const sent = JSON.parse((s.claude.ask.mock.calls[0][0] as { messages: { content: string }[] }).messages[0].content.split('\n')[1]);
    expect(sent.map((g: { key: string; lastWeek: unknown; notes: unknown[] }) => [g.key, g.lastWeek, g.notes.length])).toEqual([
      ['crop:5', { verdict: 'attention', summary: 'Specks' }, 4],
      ['zone:2', null, 1],
    ]);
    const saved = s.repo.saveReport.mock.calls[0][0] as { report: { groups: { photos: unknown[] }[]; mismatches: string[] }; costUsd: number };
    expect(saved.report.groups[0].photos).toHaveLength(3);
    expect(saved.report.groups[0].photos[0]).toEqual({ url: `${PREFIX}1.jpg`, date: '2026-12-02', seen: 'Fine' });
    expect(saved.report.mismatches).toEqual(['2026-12-02 Harvest: Guava: scale shows 12 kg, 17 kg was typed in']);
    expect(saved.costUsd).toBeCloseTo(0.016);
    expect(out.spentThisMonthUsd).toBe(0.016);
  });

  it('keeps going when last week\'s report had no groups', async () => {
    s.repo.weekNotes.mockResolvedValueOnce([row('farm', 'Whole farm', 1)]);
    s.repo.report.mockResolvedValueOnce(null).mockResolvedValueOnce({ report: {} });
    await s.svc.runDaily(MONDAY, cfg);
    expect(s.repo.saveReport).toHaveBeenCalled();
  });

  it('skips the report when the cap is reached, and reports unreadable answers', async () => {
    s.repo.weekNotes.mockResolvedValue([row('farm', 'Whole farm', 1)]);
    s.repo.spentSince.mockResolvedValueOnce(1.99);
    expect((await s.svc.runDaily(MONDAY, cfg)).reports).toBe(0);
    expect(s.claude.ask).not.toHaveBeenCalled();

    s.claude.ask.mockResolvedValueOnce(answer({}, 10, 10, 'refusal'));
    expect((await s.svc.runDaily(MONDAY, cfg)).reports).toBe(0);
    expect(s.repo.saveReport).not.toHaveBeenCalled();
  });
});

describe('FarmHealthService.view', () => {
  const member: FarmContext = { farmId: FARM, role: 'owner', permissions: ['field:read'], principal: { kind: 'member', userId: 'u1' } };

  it('gives the latest or a chosen week, with the weeks there are', async () => {
    const s = make();
    s.repo.reportWeeks.mockResolvedValue([{ periodStart: d('2026-11-30') }, { periodStart: d('2026-11-23') }]);
    s.repo.latestReport.mockResolvedValueOnce({ periodStart: d('2026-11-30'), photos: 9, createdAt: d('2026-12-07T01:00:00Z'), report: { overall: 'Fine', groups: [] } });
    expect(await s.svc.view(member, undefined, cfg)).toEqual({
      on: true,
      report: { weekStart: '2026-11-30', photos: 9, createdAt: d('2026-12-07T01:00:00Z'), overall: 'Fine', groups: [] },
      weeks: ['2026-11-30', '2026-11-23'],
    });
    expect(await s.svc.view(member, '2026-11-23', null)).toEqual({ on: false, report: null, weeks: ['2026-11-30', '2026-11-23'] });
    expect(s.repo.report).toHaveBeenCalledWith(FARM, d('2026-11-23'));
    s.repo.farmsBySlug.mockResolvedValueOnce([{ id: '999', slug: 'other' }]);
    expect((await s.svc.view(member, undefined, cfg)).on).toBe(false);
  });
});

describe('signedImageUrl', () => {
  it('signs only our own photos, asking for the 1024 px copy', () => {
    links();
    const c = photoLinkConfig()!;
    expect(signedImageUrl('https://elsewhere/x.jpg', c, 'https://api', 0)).toBeNull();
    expect(signedImageUrl(`${PREFIX}a.jpg`, c, 'https://api', 0)).toMatch(/&w=1024$/);
  });
});

describe('ClaudeClient', () => {
  it('sends a batch, reads its answers once ended, and asks single questions', async () => {
    const batches = {
      create: vi.fn(async () => ({ id: 'b1' })),
      retrieve: vi.fn(async () => ({ processing_status: 'in_progress' })),
      results: vi.fn(async () => (async function* () {
        yield { custom_id: 'work-1', result: { type: 'succeeded', message: { id: 'm1' } } };
        yield { custom_id: 'work-2', result: { type: 'errored' } };
      })()),
    };
    const c = new ClaudeClient();
    c.client = { messages: { batches, create: vi.fn(async () => ({ id: 'm2' })) } } as never;
    expect(await c.submitBatch([{ customId: 'work-1', params: { model: 'm' } as never }])).toBe('b1');
    expect(batches.create).toHaveBeenCalledWith({ requests: [{ custom_id: 'work-1', params: { model: 'm' } }] });
    expect(await c.batchAnswers('b1')).toBeNull();
    batches.retrieve.mockResolvedValueOnce({ processing_status: 'ended' });
    expect(await c.batchAnswers('b1')).toEqual([{ customId: 'work-1', message: { id: 'm1' } }, { customId: 'work-2', message: null }]);
    expect(await c.ask({ model: 'm' } as never)).toEqual({ id: 'm2' });
  });

  it('makes the real client on first use', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    const c = new ClaudeClient();
    const api = (c as unknown as { api: unknown }).api;
    expect(api).toBe(c.client);
    expect((c as unknown as { api: unknown }).api).toBe(api);
  });
});

describe('FarmHealthRepository', () => {
  let prisma: ReturnType<typeof mockPrisma>;
  let repo: FarmHealthRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new FarmHealthRepository(prisma as unknown as PrismaService);
  });

  it('finds active farms and candidate photos from our storage, never videos', async () => {
    await repo.farmsBySlug(['kovana']);
    expect(prisma.farm.findMany).toHaveBeenCalledWith({ where: { slug: { in: ['kovana'] }, isActive: true }, select: { id: true, slug: true } });
    prisma.activityPhoto.findMany.mockResolvedValue([]);
    prisma.harvestPhoto.findMany.mockResolvedValue([]);
    prisma.photo.findMany.mockResolvedValue([]);
    expect(await repo.candidates(FARM, d('2026-11-30'), d('2026-12-07'))).toEqual([[], [], []]);
    const day = { gte: d('2026-11-30'), lte: d('2026-12-07') };
    expect(prisma.activityPhoto.findMany.mock.calls[0][0].where).toEqual({ source: PhotoSource.SUPABASE, ...NOT_VIDEO, activity: { farmId: FARM, activityDate: day } });
    expect(prisma.harvestPhoto.findMany.mock.calls[0][0].where).toEqual({ source: PhotoSource.SUPABASE, ...NOT_VIDEO, harvest: { farmId: FARM, harvestDate: day } });
    expect(prisma.photo.findMany.mock.calls[0][0].where).toEqual({
      farmId: FARM, source: PhotoSource.SUPABASE, NOT: { url: { contains: '/videos/' } }, OR: [{ planting: { sowDate: day } }, { treeCheck: { checkDate: day } }],
    });
  });

  it('keeps notes and their batches', async () => {
    await repo.notesSince(FARM, d('2026-11-30'));
    expect(prisma.photoNote.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: FARM, weekStart: { gte: d('2026-11-30') } } }));
    prisma.photoNote.findMany.mockResolvedValueOnce([{ batchId: 'b1' }]);
    expect(await repo.pendingBatches()).toEqual(['b1']);
    await repo.addNotes([{ farmId: FARM, kind: 'work', photoId: 1n } as never]);
    expect(prisma.photoNote.createMany).toHaveBeenCalledWith({ data: [{ farmId: FARM, kind: 'work', photoId: 1n, status: 'pending' }], skipDuplicates: true });
    await repo.finishNote('b1', 'work', 1n, { status: 'done', costUsd: 0.001 });
    expect(prisma.photoNote.updateMany).toHaveBeenCalledWith({ where: { batchId: 'b1', kind: 'work', photoId: 1n }, data: { status: 'done', costUsd: 0.001 } });
    await repo.failBatch('b1');
    expect(prisma.photoNote.updateMany).toHaveBeenLastCalledWith({ where: { batchId: 'b1', status: 'pending' }, data: { status: 'failed', costUsd: 0 } });
    await repo.weekNotes(FARM, d('2026-11-30'));
    expect(prisma.photoNote.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: FARM, weekStart: d('2026-11-30') } }));
  });

  it('adds up the month\'s spend', async () => {
    prisma.photoNote.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '0.5' } }).mockResolvedValueOnce({ _sum: { costUsd: null } });
    prisma.farmHealthReport.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '0.25' } }).mockResolvedValueOnce({ _sum: { costUsd: null } });
    expect(await repo.spentSince(d('2026-12-01'))).toBe(0.75);
    expect(await repo.spentSince(d('2026-12-01'))).toBe(0);
    expect(prisma.farmHealthReport.aggregate).toHaveBeenCalledWith({ where: { kind: 'weekly', createdAt: { gte: d('2026-12-01') } }, _sum: { costUsd: true } });
  });

  it('reads and saves reports', async () => {
    await repo.report(FARM, d('2026-11-30'));
    expect(prisma.farmHealthReport.findUnique).toHaveBeenCalledWith({ where: { farmId_kind_periodStart: { farmId: FARM, kind: 'weekly', periodStart: d('2026-11-30') } } });
    await repo.latestReport(FARM);
    expect(prisma.farmHealthReport.findFirst).toHaveBeenCalledWith({ where: { farmId: FARM, kind: 'weekly' }, orderBy: { periodStart: 'desc' } });
    await repo.reportWeeks(FARM, 12);
    expect(prisma.farmHealthReport.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: FARM, kind: 'weekly' }, take: 12 }));
    await repo.saveReport({ farmId: FARM, weekStart: d('2026-11-30'), report: {}, photos: 1, model: 'm', costUsd: 0 });
    expect(prisma.farmHealthReport.create).toHaveBeenCalledWith({ data: { farmId: FARM, report: {}, photos: 1, model: 'm', costUsd: 0, kind: 'weekly', periodStart: d('2026-11-30') } });
  });
});

describe('controllers', () => {
  it('owners read the report; the cron needs the secret', async () => {
    const svc = { view: vi.fn(async () => 'v'), runDaily: vi.fn(async () => 'ran') };
    const member = { farmId: FARM } as FarmContext;
    expect(await new FarmHealthController(svc as never).view(member, { week: '2026-11-30' })).toBe('v');
    expect(svc.view).toHaveBeenCalledWith(member, '2026-11-30');

    const cron = new FarmHealthCronController(svc as never, {} as never);
    expect(() => cron.run('Bearer s')).toThrow(NotFoundException);
    vi.stubEnv('CRON_SECRET', 'sekret');
    expect(() => cron.run('Bearer wrong!')).toThrow(UnauthorizedException);
    expect(await cron.run('Bearer sekret')).toBe('ran');
  });

  it('compares the cron secret safely', () => {
    expect(cronAllowed(undefined, 's')).toBe(false);
    expect(cronAllowed('Bearer s', undefined)).toBe(false);
    expect(cronAllowed('Bearer x', 's')).toBe(false);
    expect(cronAllowed('Bearer s', 's')).toBe(true);
  });

  it('checks the week', async () => {
    expect((await check(FarmHealthQueryDto, { week: 'soon' })).properties).toEqual(['week']);
    expect((await check(FarmHealthQueryDto, {})).errors).toHaveLength(0);
  });
});
