import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AiSpend } from '../../../src/common/ai/ai-spend';
import type { FarmContext } from '../../../src/common/auth/principal';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import type { HarvestMonths, MonthGroupRow } from '../../../src/modules/harvests/harvest-months.logic';
import { HarvestsRepository } from '../../../src/modules/harvests/harvests.repository';
import type { UploadsService } from '../../../src/modules/uploads/uploads.service';
import type { PhotoSizesService } from '../../../src/modules/uploads/photo-sizes.service';
import { HarvestShareDto } from '../../../src/modules/harvest-share/dto/harvest-share.dto';
import { cardSvg, clip, esc, renderCard, wrap } from '../../../src/modules/harvest-share/harvest-share.card';
import { HarvestShareController } from '../../../src/modules/harvest-share/harvest-share.controller';
import {
  FAILED_KIND,
  REPORT_KIND,
  changePct,
  factsText,
  kgLabel,
  monthsBetween,
  perWeek,
  plainStory,
  previousRange,
  rangeDays,
  rangeLabel,
  storyEstimateUsd,
  storyRequest,
  toShareFacts,
  toStory,
  type ShareFacts,
} from '../../../src/modules/harvest-share/harvest-share.logic';
import { HarvestShareRepository } from '../../../src/modules/harvest-share/harvest-share.repository';
import { MAX_CANDIDATES, photoModel, pickCandidates, pickEstimateUsd, pickRequest, toPicks, type PhotoRow } from '../../../src/modules/harvest-share/harvest-share.photos';
import { photoSlot } from '../../../src/modules/harvest-share/harvest-share.card';
import { CACHE_VERSION, HarvestShareService, NO_HARVESTS_MESSAGE, cacheKey, cacheKind, cachedAnswer, limitMessage, storagePath, validDay, weekStart } from '../../../src/modules/harvest-share/harvest-share.service';
import { useCardFonts } from '../../../src/modules/harvest-share/fonts';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const FARM = '11111111-2222-3333-4444-555555555555';
const member: FarmContext = { farmId: FARM, role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };
// Wednesday 16 Dec 2026, 20:00 India time.
const NOW = Date.parse('2026-12-16T14:30:00Z');

const row = (cropId: string, name: string, localName: string | null, year: number, month: number, weightKg: number, count: number): MonthGroupRow => ({
  cropId, name, localName, year, month, weightKg, count,
});
const ROWS = [
  row('1', 'Okra', 'भिंडी', 2026, 10, 60, 10),
  row('1', 'Okra', 'भिंडी', 2026, 11, 40, 8),
  row('2', 'Tomato', 'टमाटर', 2026, 11, 50, 5),
  row('3', 'Basil', null, 2026, 12, 10, 2),
];
const ALL: HarvestMonths = {
  since: '2026-02',
  years: [2026],
  crops: [
    { cropId: '1', name: 'Okra', localName: null, weightKg: 0, count: 0, months: [], best: [10] },
    { cropId: '2', name: 'Tomato', localName: null, weightKg: 0, count: 0, months: [], best: [3] },
  ],
};
const facts = (over: Partial<Parameters<typeof toShareFacts>[0]> = {}) =>
  toShareFacts({ farm: 'Kovana Natural Farm', from: '2026-10-01', to: '2026-12-15', rows: ROWS, previousKg: 100, allTime: ALL, ...over });

describe('harvest share logic', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the weekly limit', () => {
    expect(perWeek({})).toBe(10);
    expect(perWeek({ HARVEST_SHARE_PER_WEEK: '4.7' })).toBe(4);
    expect(perWeek({ HARVEST_SHARE_PER_WEEK: '0' })).toBe(0);
    expect(perWeek({ HARVEST_SHARE_PER_WEEK: 'many' })).toBe(10);
    expect(perWeek({ HARVEST_SHARE_PER_WEEK: '-2' })).toBe(10);
    vi.stubEnv('HARVEST_SHARE_PER_WEEK', '3');
    expect(perWeek()).toBe(3);
  });

  it('counts days, the period before and the months between', () => {
    expect(rangeDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(rangeDays('2026-12-01', '2026-12-15')).toBe(15);
    expect(previousRange('2026-12-01', '2026-12-15')).toEqual({ from: '2026-11-16', to: '2026-11-30' });
    expect(monthsBetween('2025-11-20', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsBetween('2026-12-01', '2026-12-31')).toEqual(['2026-12']);
  });

  it('labels days and kilograms', () => {
    expect(rangeLabel('2026-10-01', '2026-12-15')).toBe('1 Oct – 15 Dec 2026');
    expect(rangeLabel('2025-12-20', '2026-01-05')).toBe('20 Dec 2025 – 5 Jan 2026');
    expect(rangeLabel('2026-12-15', '2026-12-15')).toBe('15 Dec 2026');
    expect(kgLabel(1234.4)).toBe('1,234 kg');
    expect(kgLabel(12.345)).toBe('12.3 kg');
    expect(kgLabel(0.04)).toBe('0 kg');
  });

  it('adds up a range: crops, months, shares, seasons and the period before', () => {
    const f = facts();
    expect(f).toMatchObject({ farm: 'Kovana Natural Farm', days: 76, weightKg: 160, count: 25, previousKg: 100 });
    expect(f.crops.map((c) => [c.name, c.weightKg, c.count, Math.round(c.share * 100), c.inSeason])).toEqual([
      ['Okra', 100, 18, 63, true],
      ['Tomato', 50, 5, 31, false],
      ['Basil', 10, 2, 6, false],
    ]);
    expect(f.months).toEqual([
      { ym: '2026-10', weightKg: 60 },
      { ym: '2026-11', weightKg: 90 },
      { ym: '2026-12', weightKg: 10 },
    ]);
    expect(changePct(f)).toBe(60);
    // Records that start after the period before: nothing to compare.
    expect(facts({ allTime: { ...ALL, since: '2026-09' } }).previousKg).toBeNull();
    expect(facts({ allTime: { ...ALL, since: null } }).previousKg).toBeNull();
    expect(changePct({ weightKg: 5, previousKg: 0 })).toBeNull();
    // A row outside the range's months still counts in the totals; ties sort by name; no kilograms → no share.
    const odd = facts({ rows: [row('8', 'Zucchini', null, 2026, 1, 0, 1), row('9', 'Amla', null, 2026, 1, 0, 1)] });
    expect(odd.crops.map((c) => [c.name, c.share])).toEqual([['Amla', 0], ['Zucchini', 0]]);
    expect(odd.months.every((m) => m.weightKg === 0)).toBe(true);
  });

  it('writes plain words from the numbers', () => {
    expect(plainStory(facts())).toEqual({
      title: 'Harvest report',
      headline: '160 kg of fresh produce from 3 crops',
      highlights: ['Okra led with 100 kg (63% of the harvest)', 'Up 60% on the 76 days before', 'Busiest month: Nov, 90 kg'],
    });
    const down = facts({ previousKg: 320 });
    expect(plainStory(down).highlights[1]).toBe('Down 50% on the 76 days before');
    // One month, no change: the in-season crops fill in.
    const one = facts({ from: '2026-10-01', to: '2026-10-31', rows: [ROWS[0]], previousKg: 60 });
    expect(plainStory(one)).toEqual({ title: 'Harvest report', headline: '60 kg of fresh produce from 1 crop', highlights: ['Okra led with 60 kg (100% of the harvest)', 'In season: Okra'] });
    // Nothing harvested at all.
    expect(plainStory(facts({ rows: [], previousKg: 0, allTime: { ...ALL, since: null } })).highlights).toEqual([]);
    // Months with no kilograms have no busiest month.
    expect(plainStory(facts({ rows: [row('8', 'Zucchini', null, 2026, 1, 0, 1)], previousKg: 0 })).highlights).toEqual(['Zucchini led with 0 kg (0% of the harvest)']);
  });

  it('asks Claude with the facts only, lean and short', () => {
    const req = storyRequest('claude-sonnet-5-5', facts());
    expect(req).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 400, output_config: { effort: 'low' } });
    expect(req.messages[0].content).toBe(factsText(facts()));
    expect(factsText(facts())).toBe(
      [
        'Farm: Kovana Natural Farm',
        'Period: 1 Oct – 15 Dec 2026 (76 days)',
        'Total: 160 kg in 25 harvests of 3 crops',
        'Previous 76 days: 100 kg (change +60%)',
        'Crops (name | Hindi | kg | share | in its best season):',
        'Okra | भिंडी | 100 kg | 63% | yes',
        'Tomato | टमाटर | 50 kg | 31% | no',
        'Basil | - | 10 kg | 6% | no',
        'By month: Oct 2026 60 kg, Nov 2026 90 kg, Dec 2026 10 kg',
      ].join('\n'),
    );
    expect(factsText(facts({ previousKg: 320 }))).toContain('(change -50%)');
    expect(factsText(facts({ previousKg: 0 }))).toContain('Previous 76 days: 0 kg\n');
    const one = factsText(facts({ from: '2026-10-01', to: '2026-10-31', rows: [ROWS[0]], allTime: { ...ALL, since: null } }));
    expect(one).toContain('Previous period: no records');
    expect(one).not.toContain('By month');
    expect(storyEstimateUsd('claude-sonnet-5-5')).toBeGreaterThan(0);
  });

  it("keeps Claude's words only when they fit, else the plain ones", () => {
    const f = facts();
    const plain = plainStory(f);
    expect(toStory({ title: ' Autumn  harvest ', headline: 'Okra led the autumn.', highlights: ['One', 'Two', 'Three', 'Four'] }, f)).toEqual({
      story: { title: 'Autumn harvest', headline: 'Okra led the autumn.', highlights: ['One', 'Two', 'Three'] },
      ai: true,
    });
    expect(toStory({ title: 'x'.repeat(40), headline: 7, highlights: ['Only one', ''] }, f)).toEqual({
      story: { title: plain.title, headline: plain.headline, highlights: plain.highlights },
      ai: true,
    });
    expect(toStory(null, f)).toEqual({ story: plain, ai: false });
    expect(toStory('text', f)).toEqual({ story: plain, ai: false });
    expect(toStory({ highlights: 'no' }, f)).toEqual({ story: plain, ai: false });
  });
});

describe('harvest share card', () => {
  it('escapes, clips and wraps text', () => {
    expect(esc(`<a href="x">Tom & Jerry's</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
    expect(clip('Bottle gourd', 20)).toBe('Bottle gourd');
    expect(clip('Bottle gourd long name', 10)).toBe('Bottle go…');
    expect(wrap('one two three four', 9, 3)).toEqual(['one two', 'three', 'four']);
    expect(wrap('one two three four', 9, 2)).toEqual(['one two', 'three fo…']);
    expect(wrap('supercalifragilistic word', 8, 2)).toEqual(['superca…', 'word']);
  });

  const story = { title: 'Autumn harvest', headline: 'Okra & tomato <led>', highlights: ['Okra led', 'Tomato second'] };

  it('draws the numbers, crops, months and words', () => {
    const { svg, height } = cardSvg({ facts: facts(), story, madeOn: '2026-12-16', ai: true });
    expect(svg).toContain('KOVANA NATURAL FARM');
    expect(svg).toContain('1 Oct – 15 Dec 2026');
    expect(svg).toContain('>160</tspan>');
    expect(svg).toContain('25 harvests · 3 crops · 76 days');
    expect(svg).toContain('+60% vs previous 76 days');
    expect(svg).toContain('Okra &amp; tomato &lt;led&gt;');
    expect(svg).toContain('भिंडी');
    expect(svg).toContain('In its best months');
    expect(svg).toContain('BY MONTH');
    expect(svg).toContain('>Nov<');
    expect(svg).toContain('Summary written with AI · 16 Dec 2026');
    expect(height).toBeGreaterThan(1200);
  });

  it('handles one day, a fall, many months across years, many crops and no words', () => {
    const many = Array.from({ length: 9 }, (_, i) => row(String(i + 10), `Crop ${i}`, null, 2025 + Math.floor((i + 6) / 12), ((i + 6) % 12) + 1, 10 - i, 1));
    const f = facts({ from: '2025-07-01', to: '2026-03-31', rows: many, previousKg: 1000, allTime: { ...ALL, since: '2024-01' } });
    const { svg } = cardSvg({ facts: f, story: { ...story, highlights: [] }, madeOn: '2026-12-16', ai: false });
    expect(svg).toContain('−');
    expect(svg).toContain('>Jul &#39;25<');
    expect(svg).toContain('>Jan &#39;26<');
    expect(svg).toContain('+ 4 more crops');
    expect(svg).not.toContain('In its best months');
    expect(svg).not.toContain('written with AI');
    const single: ShareFacts = { ...facts({ from: '2026-12-15', to: '2026-12-15', rows: [row('3', 'Basil', null, 2026, 12, 1, 1)], previousKg: 1 }) };
    const one = cardSvg({ facts: single, story, madeOn: '2026-12-16', ai: false }).svg;
    expect(one).toContain('1 harvest · 1 crop · 1 day');
    expect(one).toContain('0% vs previous 1 days');
    expect(one).not.toContain('BY MONTH');
    // Eight rows without a chart, one left over.
    const nine = facts({ from: '2026-12-01', to: '2026-12-15', rows: Array.from({ length: 9 }, (_, i) => row(String(i), `C${i}`, null, 2026, 12, 9 - i, 1)) });
    expect(cardSvg({ facts: nine, story, madeOn: '2026-12-16', ai: false }).svg).toContain('+ 1 more crop<');
    // Nothing harvested in any month still draws.
    const empty = { ...single, crops: [], months: [{ ym: '2026-11', weightKg: 0 }, { ym: '2026-12', weightKg: 0 }], previousKg: null };
    expect(cardSvg({ facts: empty, story, madeOn: '2026-12-16', ai: false }).svg).toContain('BY MONTH');
  });

  it('renders a PNG with its own fonts', async () => {
    const png = await renderCard({ facts: facts(), story, madeOn: '2026-12-16', ai: true });
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.length).toBeGreaterThan(20_000);
    const dir = useCardFonts();
    expect(useCardFonts('/elsewhere')).toBe(dir);
    expect(dir).toBe(join(tmpdir(), 'kovana-card-fonts'));
    expect(process.env.FONTCONFIG_FILE).toBe(join(dir, 'fonts.conf'));
    expect(readFileSync(join(dir, 'fonts.conf'), 'utf8')).toContain(`<dir>${dir}</dir>`);
    expect(existsSync(join(dir, 'Mukta-Bold.ttf'))).toBe(true);
  });
});

function make() {
  const prisma = mockPrisma();
  prisma.farm.findUnique.mockResolvedValue({ name: 'Kovana Natural Farm', slug: 'Kovana' });
  prisma.$queryRaw.mockResolvedValue(ROWS);
  prisma.harvest.aggregate.mockResolvedValue({ _sum: { weightKg: 100 } });
  prisma.assistCall.count.mockResolvedValue(3);
  prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: 0.5 } });
  prisma.assistCall.create.mockResolvedValue({ id: 7n });
  prisma.assistCall.update.mockResolvedValue({ id: 7n });
  prisma.assistCall.delete.mockResolvedValue({ id: 7n });
  const claude = {
    ask: vi.fn(async (..._a: unknown[]): Promise<unknown> => ({
      model: 'claude-sonnet-5-5',
      stop_reason: 'end_turn',
      usage: { input_tokens: 1000, output_tokens: 100 },
      content: [{ type: 'text', text: JSON.stringify({ title: 'Autumn harvest', headline: 'Okra led.', highlights: ['A', 'B'] }) }],
    })),
  };
  const ai = { leftSince: vi.fn(async (..._a: unknown[]) => 4) };
  const uploads = { saveFile: vi.fn(async (path: string) => `https://s/storage/v1/object/public/farm-photos/${path}`) };
  const sizes = { sized: vi.fn(async (..._a: unknown[]): Promise<Buffer | null> => null) };
  const svc = new HarvestShareService(
    new HarvestShareRepository(prisma as unknown as PrismaService),
    new HarvestsRepository(prisma as unknown as PrismaService),
    uploads as unknown as UploadsService,
    sizes as unknown as PhotoSizesService,
    claude as unknown as ClaudeClient,
    ai as unknown as AiSpend,
  );
  return { prisma, claude, ai, uploads, sizes, svc };
}

describe('HarvestShareService', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    s = make();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('knows the week (Monday, India time) and real days', () => {
    expect(weekStart(NOW).toISOString()).toBe('2026-12-13T18:30:00.000Z');
    // Sunday 23:00 India time is still last week; Monday 00:10 the new one.
    expect(weekStart(Date.parse('2026-12-20T17:30:00Z')).toISOString()).toBe('2026-12-13T18:30:00.000Z');
    expect(weekStart(Date.parse('2026-12-20T18:40:00Z')).toISOString()).toBe('2026-12-20T18:30:00.000Z');
    expect(validDay('2026-02-28')).toBe(true);
    expect(validDay('2026-02-30')).toBe(false);
    expect(validDay('2026-13-01')).toBe(false);
  });

  it("says this week's count", async () => {
    expect(await s.svc.status(member, NOW)).toEqual({ perWeek: 10, used: 3, left: 7, resetsAt: '2026-12-20T18:30:00.000Z', ai: true });
    expect(s.prisma.assistCall.count).toHaveBeenCalledWith({ where: { farmId: FARM, kind: REPORT_KIND, createdAt: { gte: new Date('2026-12-13T18:30:00Z') } } });
    s.prisma.assistCall.count.mockResolvedValueOnce(12);
    s.prisma.farm.findUnique.mockResolvedValueOnce(null);
    expect(await s.svc.status(member, NOW)).toMatchObject({ used: 12, left: 0, ai: false });
    expect((await s.svc.status(member)).perWeek).toBe(10);
  });

  it('refuses bad ranges before counting anything', async () => {
    const bad = async (from: string, to: string, msg: string) => {
      await expect(s.svc.create(member, { from, to }, NOW)).rejects.toThrow(msg);
    };
    await bad('2026-02-30', '2026-03-01', 'Pick real days.');
    await bad('2026-03-01', '2026-02-30', 'Pick real days.');
    await bad('2026-12-10', '2026-12-01', 'The first day must be before the last day.');
    await bad('2026-12-01', '2026-12-17', "The last day can't be after today.");
    await bad('2025-12-01', '2026-12-16', 'A report covers at most 366 days.');
    s.prisma.$queryRaw.mockResolvedValueOnce([]);
    const err = await s.svc.create(member, { from: '2026-12-01', to: '2026-12-15' }, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).getResponse()).toMatchObject({ code: 'NO_HARVESTS', message: NO_HARVESTS_MESSAGE });
    expect(s.prisma.assistCall.create).not.toHaveBeenCalled();
  });

  it("makes the card with Claude's words, stores it and counts it", async () => {
    const out = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(out).toMatchObject({ from: '2026-10-01', to: '2026-12-15', title: 'Autumn harvest', headline: 'Okra led.', highlights: ['A', 'B'], weightKg: 160, ai: true, photos: 0, left: 7, perWeek: 10 });
    expect(s.prisma.harvestPhoto.findMany).not.toHaveBeenCalled();
    expect(out.url).toMatch(new RegExp(`^https://s/storage/v1/object/public/farm-photos/${FARM}/reports/harvest/2026-12/[0-9a-f-]+\\.png$`));
    const [, png, type] = s.uploads.saveFile.mock.calls[0] as unknown as [string, Buffer, string];
    expect(type).toBe('image/png');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(s.prisma.assistCall.create).toHaveBeenCalledWith({ data: { farmId: FARM, userId: 'u1', kind: REPORT_KIND, costUsd: storyEstimateUsd('claude-sonnet-5-5') }, select: { id: true } });
    expect(s.prisma.assistCall.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { costUsd: 0.003 }, select: { id: true } });
    // Previous period: the 76 days before.
    expect(s.prisma.harvest.aggregate).toHaveBeenCalledWith({ where: { farmId: FARM, harvestDate: { gte: new Date('2026-07-17'), lte: new Date('2026-09-30') } }, _sum: { weightKg: true } });
  });

  it('refuses past the weekly limit and leaves no row', async () => {
    s.prisma.assistCall.count.mockResolvedValueOnce(11);
    const err = (await s.svc.create(member, { from: '2026-12-01', to: '2026-12-15' }, NOW).catch((e: unknown) => e)) as HttpException;
    expect(err.getStatus()).toBe(429);
    expect(err.getResponse()).toEqual({ code: 'REPORT_LIMIT', message: limitMessage(10) });
    expect(s.prisma.assistCall.delete).toHaveBeenCalledWith({ where: { id: 7n }, select: { id: true } });
    expect(s.claude.ask).not.toHaveBeenCalled();
    vi.stubEnv('HARVEST_SHARE_PER_WEEK', '0');
    s.prisma.assistCall.count.mockResolvedValueOnce(1);
    await expect(s.svc.create(member, { from: '2026-12-01', to: '2026-12-15' }, NOW)).rejects.toThrow('Harvest reports are off for this farm.');
  });

  it('uses plain words when Claude is off, over budget or fails', async () => {
    const plainRun = async () => {
      const out = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
      expect(out).toMatchObject({ title: 'Harvest report', ai: false });
    };
    s.prisma.farm.findUnique.mockResolvedValueOnce({ name: 'Other', slug: 'other' });
    await plainRun();
    expect(s.prisma.assistCall.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ costUsd: 0 }) }));
    s.prisma.farm.findUnique.mockResolvedValueOnce(null);
    await plainRun();
    s.ai.leftSince.mockResolvedValueOnce(0);
    await plainRun();
    s.prisma.assistCall.aggregate.mockResolvedValueOnce({ _sum: { costUsd: 3.5 } });
    await plainRun();
    s.prisma.assistCall.aggregate.mockResolvedValueOnce({ _sum: { costUsd: null } });
    s.claude.ask.mockRejectedValueOnce(new Error('overloaded'));
    await plainRun();
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    await plainRun();
    expect(s.claude.ask).toHaveBeenCalledTimes(1);
  });

  it('keeps the cost but leaves the weekly count when the picture fails', async () => {
    s.uploads.saveFile.mockRejectedValueOnce(new Error('storage down'));
    await expect(s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW)).rejects.toThrow('storage down');
    expect(s.prisma.assistCall.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { costUsd: 0.003, kind: FAILED_KIND }, select: { id: true } });
  });

  it('uses the clock when not given one', async () => {
    s.prisma.harvest.aggregate.mockResolvedValueOnce({ _sum: { weightKg: null } });
    const out = await s.svc.create(member, { from: '2026-10-01', to: '2026-10-31' });
    expect(out.from).toBe('2026-10-01');
  });
});

const PREFIX = `https://s.supabase.co/storage/v1/object/public/farm-photos/${FARM}/`;
const photoRow = (id: number, harvestId: number, crop: string | null, day: string): PhotoRow => ({
  id: BigInt(id),
  url: `${PREFIX}activities/2026-12/p${id}.jpg`,
  harvest: { id: BigInt(harvestId), harvestDate: new Date(day), crop: crop ? { name: crop } : null },
});
const jpeg = (color: string, w = 800, h = 600) =>
  import('sharp').then(({ default: sharp }) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer());

describe('harvest report photos', () => {
  it('offers a few photos per crop, biggest crops first, one per harvest before a second', () => {
    const rows = [
      photoRow(1, 10, 'Okra', '2026-12-01'),
      photoRow(2, 10, 'Okra', '2026-12-01'),
      photoRow(3, 11, 'Okra', '2026-12-05'),
      photoRow(4, 12, 'Okra', '2026-12-03'),
      photoRow(5, 13, 'Okra', '2026-12-02'),
      photoRow(6, 20, 'Tomato', '2026-12-04'),
      photoRow(7, 30, null, '2026-12-06'),
      photoRow(8, 40, 'Mint', '2026-12-07'),
    ];
    const got = pickCandidates(rows, ['Tomato', 'Okra']);
    expect(got.map((c) => c.caption)).toEqual([
      'Tomato · 4 Dec', 'Okra · 5 Dec', 'Harvest · 6 Dec', 'Mint · 7 Dec',
      'Okra · 3 Dec', 'Okra · 2 Dec',
    ]);
    // Twenty crops: never more than the cap.
    const many = Array.from({ length: 20 }, (_, i) => photoRow(100 + i, 100 + i, `Crop ${i}`, '2026-12-01'));
    expect(pickCandidates(many, [])).toHaveLength(MAX_CANDIDATES);
    expect(pickCandidates([], ['Okra'])).toEqual([]);
  });

  it('asks Haiku with numbered small photos and checks its picks', () => {
    expect(photoModel()).toBe('claude-haiku-5-5');
    vi.stubEnv('HARVEST_SHARE_PHOTO_MODEL', 'claude-sonnet-5-5');
    expect(photoModel()).toBe('claude-sonnet-5-5');
    vi.unstubAllEnvs();
    const req = pickRequest('claude-haiku-5-5', [{ caption: 'Okra · 5 Dec', data: 'AAA' }, { caption: 'Mint · 7 Dec', data: 'BBB' }]);
    expect(req.model).toBe('claude-haiku-5-5');
    expect(req.output_config).toMatchObject({ effort: 'low', format: { type: 'json_schema' } });
    const content = req.messages[0].content as { type: string; text?: string; source?: { data: string } }[];
    expect(content.map((c) => c.text ?? c.source?.data)).toEqual(['Photo 1: Okra · 5 Dec', 'AAA', 'Photo 2: Mint · 7 Dec', 'BBB', 'Which photos (1-2) should go on the report?']);
    expect(String(req.system)).toMatch(/pick none/);
    expect(toPicks({ best: [2, 2, 9, 0, 1.5, 1, 3] }, 3)).toEqual([1, 0, 2]);
    expect(toPicks({ best: [1, 2, 3, 4] }, 5)).toEqual([0, 1, 2]);
    expect(toPicks({ best: 'all' }, 3)).toEqual([]);
    expect(toPicks(null, 3)).toEqual([]);
    expect(pickEstimateUsd('claude-haiku-5-5')).toBeLessThan(0.002);
  });

  it("knows a farm photo's storage path and nothing else", () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.supabase.co');
    expect(storagePath(FARM, `${PREFIX}activities/2026-12/a%20b.jpg`)).toBe(`${FARM}/activities/2026-12/a b.jpg`);
    expect(storagePath(FARM, 'https://elsewhere.com/x.jpg')).toBeNull();
    expect(storagePath(FARM, `${PREFIX}%E0%A4%A`)).toBeNull();
    expect(storagePath(FARM, `${PREFIX}a/../../b.jpg`)).toBeNull();
    vi.stubEnv('SUPABASE_URL', '');
    expect(storagePath(FARM, `${PREFIX}a.jpg`)).toBeNull();
    vi.unstubAllEnvs();
  });

  it('draws the picked photos on the card and leaves out what is not a photo', async () => {
    const facts = toShareFacts({ farm: 'Kovana', from: '2026-12-01', to: '2026-12-15', rows: ROWS.slice(3), previousKg: 0, allTime: ALL });
    const story = plainStory(facts);
    const svg = cardSvg({ facts, story, madeOn: '2026-12-16', ai: false, photos: [{ href: 'data:image/jpeg;base64,AA', caption: 'Okra · 5 Dec' }] }).svg;
    expect(svg).toContain('<image href="data:image/jpeg;base64,AA"');
    expect(svg).toContain('clipPath id="photo0"');
    expect(svg).toContain('Okra · 5 Dec');
    expect(photoSlot(1)).toEqual({ width: 936, height: 560 });
    expect(photoSlot(3)).toEqual({ width: 296, height: 340 });
    const plain = await renderCard({ facts, story, madeOn: '2026-12-16', ai: false });
    const withPhotos = await renderCard({ facts, story, madeOn: '2026-12-16', ai: false }, [
      { image: await jpeg('#3a7d2c'), caption: 'Okra · 5 Dec' },
      { image: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), caption: 'not a photo' },
      // Starts like a JPEG but isn't one: sharp can't read it, so it is left out.
      { image: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), caption: 'broken' },
    ]);
    const { default: sharp } = await import('sharp');
    const [a, b] = await Promise.all([sharp(plain).metadata(), sharp(withPhotos).metadata()]);
    expect(b.height! - a.height!).toBe(560 + 90);
  });
});

describe('HarvestShareService with photos', () => {
  let s: ReturnType<typeof make>;
  const pickAnswer = (best: unknown) => ({
    model: 'claude-haiku-5-5',
    stop_reason: 'end_turn',
    usage: { input_tokens: 4000, output_tokens: 200 },
    content: [{ type: 'text', text: JSON.stringify({ best }) }],
  });
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    vi.stubEnv('SUPABASE_URL', 'https://s.supabase.co');
    s = make();
    s.prisma.harvestPhoto.findMany.mockResolvedValue([
      photoRow(1, 10, 'Okra', '2026-12-05'),
      photoRow(2, 11, 'Tomato', '2026-12-04'),
      { ...photoRow(3, 12, 'Basil', '2026-12-03'), url: 'https://drive.google.com/x' },
      photoRow(4, 13, 'Basil', '2026-12-02'),
    ]);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('lets Haiku pick from small copies and draws the picks from the bigger copy', async () => {
    const tile = await jpeg('#3a7d2c', 400, 300);
    const big = await jpeg('#b8321f', 1280, 960);
    s.sizes.sized.mockImplementation(async (path: unknown, w: unknown) => {
      if (String(path).endsWith('p4.jpg')) return null; // e.g. a HEIC file: not offered
      if (w === '1280') return String(path).endsWith('p1.jpg') ? big : null;
      return tile;
    });
    s.claude.ask.mockImplementation(async (req: unknown) => ((req as { model: string }).model === 'claude-haiku-5-5' ? pickAnswer([2, 1]) : (await make().claude.ask())));
    const out = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW);
    expect(out.photos).toBe(2);
    expect(s.prisma.harvestPhoto.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ source: 'SUPABASE', harvest: { farmId: FARM, harvestDate: { gte: new Date('2026-10-01'), lte: new Date('2026-12-15') } } }), take: 300 }));
    const pick = s.claude.ask.mock.calls.map((c) => c[0] as { model: string; messages: { content: { type: string; text?: string }[] }[] }).find((r) => r.model === 'claude-haiku-5-5')!;
    expect(pick.messages[0].content.filter((c) => c.type === 'image')).toHaveLength(2);
    expect(pick.messages[0].content[0].text).toBe('Photo 1: Okra · 5 Dec');
    // Reserved for both calls; settled at the real cost of both.
    expect(s.prisma.assistCall.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ costUsd: storyEstimateUsd('claude-sonnet-5-5') + pickEstimateUsd('claude-haiku-5-5') }) }));
    expect(s.prisma.assistCall.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { costUsd: 0.003 + 0.0005 }, select: { id: true } });
  });

  it('adds no photos when none is good, none can be read, Claude fails or AI is off', async () => {
    const tile = await jpeg('#3a7d2c', 400, 300);
    s.sizes.sized.mockResolvedValue(tile);
    s.claude.ask.mockImplementation(async (req: unknown) => ((req as { model: string }).model === 'claude-haiku-5-5' ? pickAnswer([]) : (await make().claude.ask())));
    expect((await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW)).photos).toBe(0);

    s.claude.ask.mockImplementation(async (req: unknown) => {
      if ((req as { model: string }).model === 'claude-haiku-5-5') throw new Error('overloaded');
      return make().claude.ask();
    });
    expect((await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW))).toMatchObject({ photos: 0, ai: true });

    s.sizes.sized.mockRejectedValue(new Error('not found'));
    s.claude.ask.mockClear();
    expect((await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW)).photos).toBe(0);
    expect(s.claude.ask).toHaveBeenCalledTimes(1);

    s.prisma.farm.findUnique.mockResolvedValueOnce({ name: 'Other', slug: 'other' });
    s.claude.ask.mockClear();
    s.sizes.sized.mockClear();
    expect((await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW)).photos).toBe(0);
    expect(s.claude.ask).not.toHaveBeenCalled();
    expect(s.sizes.sized).not.toHaveBeenCalled();
  });
});

describe('HarvestShareService saved reports', () => {
  let s: ReturnType<typeof make>;
  const savedUrl = `${PREFIX}reports/harvest/2026-12/old.png`;
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    vi.stubEnv('SUPABASE_URL', 'https://s.supabase.co');
    s = make();
    s.uploads.saveFile.mockImplementation(async (path: string) => `https://s.supabase.co/storage/v1/object/public/farm-photos/${path}`);
    (s.uploads as unknown as { removeFile: ReturnType<typeof vi.fn> }).removeFile = vi.fn(async () => true);
    s.prisma.farmHealthReport.upsert.mockResolvedValue({ id: 5n });
    s.prisma.farmHealthReport.delete.mockResolvedValue({ id: 5n });
  });
  afterEach(() => vi.unstubAllEnvs());
  const removeFile = () => (s.uploads as unknown as { removeFile: ReturnType<typeof vi.fn> }).removeFile;

  it('keys a report by everything on it', () => {
    const facts = toShareFacts({ farm: 'Kovana', from: '2026-12-01', to: '2026-12-15', rows: ROWS.slice(3), previousKg: 0, allTime: ALL });
    const k = cacheKey(facts, 'claude-sonnet-5-5', []);
    expect(cacheKey(facts, 'claude-sonnet-5-5', [])).toBe(k);
    expect(cacheKey(facts, null, [])).not.toBe(k);
    expect(cacheKey({ ...facts, weightKg: facts.weightKg + 1 }, 'claude-sonnet-5-5', [])).not.toBe(k);
    expect(cacheKey(facts, 'claude-sonnet-5-5', [{ url: 'u', caption: 'c', crop: 'Okra' }])).not.toBe(k);
    expect(cacheKind('2026-12-15', true)).toBe('harvest-share:2026-12-15:photos');
    expect(cacheKind('2026-12-15', false)).toBe('harvest-share:2026-12-15:plain');
    const saved = { v: CACHE_VERSION, key: k, url: 'u', title: 't', headline: 'h', highlights: ['a'], weightKg: 1, ai: true, photos: 0, from: 'x' };
    expect(cachedAnswer(saved, k)).toEqual({ url: 'u', title: 't', headline: 'h', highlights: ['a'], weightKg: 1, ai: true, photos: 0 });
    expect(cachedAnswer(saved, 'other')).toBeNull();
    expect(cachedAnswer({ ...saved, v: 0 }, k)).toBeNull();
    expect(cachedAnswer(null, k)).toBeNull();
  });

  it('saves a new report, then answers the same days from it: no AI, not counted', async () => {
    const first = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(first.cached).toBe(false);
    const [args] = s.prisma.farmHealthReport.upsert.mock.calls[0] as [{ where: unknown; create: { report: Record<string, unknown>; costUsd: number; kind: string } }];
    expect(args.where).toEqual({ farmId_kind_periodStart: { farmId: FARM, kind: 'harvest-share:2026-12-15:plain', periodStart: new Date('2026-10-01') } });
    expect(args.create).toMatchObject({ kind: 'harvest-share:2026-12-15:plain', costUsd: 0, report: { v: CACHE_VERSION, from: '2026-10-01', to: '2026-12-15', madeOn: '2026-12-16', url: first.url, title: 'Autumn harvest' } });
    // Nothing saved before: nothing to remove.
    expect(removeFile()).not.toHaveBeenCalled();

    s.prisma.farmHealthReport.findUnique.mockResolvedValue({ report: args.create.report });
    s.claude.ask.mockClear();
    s.prisma.assistCall.create.mockClear();
    s.uploads.saveFile.mockClear();
    const again = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(again).toEqual({ ...first, cached: true, left: 7 });
    expect(s.claude.ask).not.toHaveBeenCalled();
    expect(s.prisma.assistCall.create).not.toHaveBeenCalled();
    expect(s.uploads.saveFile).not.toHaveBeenCalled();
  });

  it('makes it again when the records changed, and drops the old picture', async () => {
    s.prisma.farmHealthReport.findUnique.mockResolvedValue({ report: { v: CACHE_VERSION, key: 'older-records', url: savedUrl } });
    const out = await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(out.cached).toBe(false);
    expect(s.claude.ask).toHaveBeenCalled();
    expect(removeFile()).toHaveBeenCalledWith(`${FARM}/reports/harvest/2026-12/old.png`);
    // An address outside the farm's reports folder is never removed.
    removeFile().mockClear();
    s.prisma.farmHealthReport.findUnique.mockResolvedValue({ report: { v: CACHE_VERSION, key: 'older', url: `${PREFIX}activities/x.jpg` } });
    await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    s.prisma.farmHealthReport.findUnique.mockResolvedValue({ report: { v: CACHE_VERSION, key: 'older', url: 5 } });
    await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(removeFile()).not.toHaveBeenCalled();
  });

  it("doesn't keep a report made with plain words because Claude failed, or with a failed photo step", async () => {
    s.claude.ask.mockRejectedValueOnce(new Error('overloaded'));
    expect((await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW)).ai).toBe(false);
    s.prisma.harvestPhoto.findMany.mockResolvedValue([photoRow(1, 10, 'Okra', '2026-12-05')]);
    s.sizes.sized.mockRejectedValue(new Error('storage down'));
    await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15', photos: true }, NOW);
    expect(s.prisma.farmHealthReport.upsert).not.toHaveBeenCalled();
    // AI off for the farm: plain words are what it always gets, so they are kept.
    s.prisma.farm.findUnique.mockResolvedValueOnce({ name: 'Other', slug: 'other' });
    await s.svc.create(member, { from: '2026-10-01', to: '2026-12-15' }, NOW);
    expect(s.prisma.farmHealthReport.upsert).toHaveBeenCalledTimes(1);
  });

  it('lists saved reports and deletes one with its picture', async () => {
    s.prisma.farmHealthReport.findMany.mockResolvedValue([
      { id: 5n, report: { url: savedUrl, from: '2026-10-01', to: '2026-12-15', madeOn: '2026-12-16', title: 't', headline: 'h', weightKg: 9, photos: 2, ai: true } },
      { id: 6n, report: { url: savedUrl, from: '2026-11-01', to: '2026-11-30', title: 't2', headline: 'h2', weightKg: 3, photos: 0, ai: false } },
      { id: 7n, report: null },
      { id: 8n, report: { url: savedUrl } },
    ]);
    expect(await s.svc.saved(member)).toEqual([
      { id: '5', from: '2026-10-01', to: '2026-12-15', madeOn: '2026-12-16', title: 't', headline: 'h', weightKg: 9, photos: 2, ai: true, url: savedUrl },
      { id: '6', from: '2026-11-01', to: '2026-11-30', madeOn: '2026-11-30', title: 't2', headline: 'h2', weightKg: 3, photos: 0, ai: false, url: savedUrl },
    ]);
    expect(s.prisma.farmHealthReport.findMany).toHaveBeenCalledWith({ where: { farmId: FARM, kind: { startsWith: 'harvest-share:' } }, orderBy: { updatedAt: 'desc' }, take: 100, select: { id: true, report: true } });

    s.prisma.farmHealthReport.findFirst.mockResolvedValueOnce({ id: 5n, report: { url: savedUrl } });
    await s.svc.remove(member, '5');
    expect(s.prisma.farmHealthReport.findFirst).toHaveBeenCalledWith({ where: { id: 5n, farmId: FARM, kind: { startsWith: 'harvest-share:' } }, select: { id: true, report: true } });
    expect(s.prisma.farmHealthReport.delete).toHaveBeenCalledWith({ where: { id: 5n }, select: { id: true } });
    expect(removeFile()).toHaveBeenCalledWith(`${FARM}/reports/harvest/2026-12/old.png`);
    s.prisma.farmHealthReport.findFirst.mockResolvedValueOnce({ id: 6n, report: null });
    await s.svc.remove(member, '6');
    expect(removeFile()).toHaveBeenCalledTimes(1);
    s.prisma.farmHealthReport.findFirst.mockResolvedValueOnce(null);
    await expect(s.svc.remove(member, '9')).rejects.toThrow('Report not found');
  });
});

describe('HarvestShareController', () => {
  it('is for Owners and Managers, signed in with Google', () => {
    const r = new Reflector();
    expect(r.get(PERMISSIONS_KEY, HarvestShareController)).toEqual(['field:write']);
    expect(r.get(MEMBERS_ONLY_KEY, HarvestShareController)).toBe(true);
  });

  it('passes calls on', async () => {
    const svc = { status: vi.fn(async () => 's'), create: vi.fn(async () => 'c'), saved: vi.fn(async () => 'l'), remove: vi.fn(async () => undefined) };
    const c = new HarvestShareController(svc as never);
    expect(await c.status(member)).toBe('s');
    expect(await c.saved(member)).toBe('l');
    await c.remove(member, '5');
    expect(svc.remove).toHaveBeenCalledWith(member, '5');
    expect(await c.create(member, { from: '2026-12-01', to: '2026-12-15' })).toBe('c');
    expect(svc.create).toHaveBeenCalledWith(member, { from: '2026-12-01', to: '2026-12-15' });
  });

  it('checks the days look like days', async () => {
    expect((await check(HarvestShareDto, { from: '2026-12-01', to: '2026-12-15' })).errors).toEqual([]);
    expect((await check(HarvestShareDto, { from: '1 Dec', to: 5 })).properties.sort()).toEqual(['from', 'to']);
    expect((await check(HarvestShareDto, { from: '2026-12-01', to: '2026-12-15', photos: true })).errors).toEqual([]);
    expect((await check(HarvestShareDto, { from: '2026-12-01', to: '2026-12-15', photos: 'yes' })).properties).toEqual(['photos']);
  });
});
