import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, HttpException } from '@nestjs/common';
import { assistConfig } from '../../../src/modules/assist/assist.config';
import { MAX_KG, harvestPhotoEstimateUsd, harvestPhotoRequest, toHarvestPhotoRead } from '../../../src/modules/assist/assist.logic';
import { AssistRepository } from '../../../src/modules/assist/assist.repository';
import { ASSIST_BUDGET_MESSAGE, ASSIST_DAILY_MESSAGE, ASSIST_OFF_MESSAGE, AssistService } from '../../../src/modules/assist/assist.service';
import { AssistController } from '../../../src/modules/assist/assist.controller';
import { HarvestPhotoDto, MAX_IMAGE_CHARS } from '../../../src/modules/assist/dto/assist.dto';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const FARM = '11111111-2222-3333-4444-555555555555';
const member: FarmContext = { farmId: FARM, role: 'manager', permissions: [], principal: { kind: 'member', userId: 'u1' } };
const crops = [
  { id: '5', name: 'Okra', localName: 'भिंडी' },
  { id: '6', name: 'Guava', localName: null },
];
// 5 Dec 2026, 22:00 India time.
const NOW = Date.parse('2026-12-05T16:30:00Z');

function answer(json: unknown, stop = 'end_turn') {
  return {
    model: 'claude-sonnet-5-5',
    stop_reason: stop,
    usage: { input_tokens: 2000, output_tokens: 30 },
    content: [{ type: 'text', text: JSON.stringify(json) }],
  };
}

describe('assistConfig', () => {
  it('is off without farms or without a key', () => {
    expect(assistConfig({ ANTHROPIC_API_KEY: 'k' })).toBeNull();
    expect(assistConfig({ ASSIST_FARMS: 'kovana' })).toBeNull();
    // An empty ASSIST_FARMS turns it off even when the health report is on.
    expect(assistConfig({ ANTHROPIC_API_KEY: 'k', ASSIST_FARMS: '', FARM_HEALTH_FARMS: 'kovana' })).toBeNull();
  });

  it('follows the health report farms by default, with defaults for the rest', () => {
    expect(assistConfig({ ANTHROPIC_API_KEY: 'k', FARM_HEALTH_FARMS: ' Kovana , demo ' })).toEqual({
      farms: ['kovana', 'demo'], model: 'claude-sonnet-5-5', monthlyUsd: 3, perDay: 60,
    });
  });

  it('reads its own settings and ignores bad numbers', () => {
    expect(assistConfig({ ANTHROPIC_API_KEY: 'k', ASSIST_FARMS: 'kovana', ASSIST_MODEL: 'claude-haiku-5-5', ASSIST_MONTHLY_USD: '1.5', ASSIST_PER_DAY: '10.7' })).toEqual({
      farms: ['kovana'], model: 'claude-haiku-5-5', monthlyUsd: 1.5, perDay: 10,
    });
    expect(assistConfig({ ANTHROPIC_API_KEY: 'k', ASSIST_FARMS: 'kovana', ASSIST_MONTHLY_USD: 'lots', ASSIST_PER_DAY: '-1' })).toMatchObject({ monthlyUsd: 3, perDay: 60 });
  });

  it('reads process.env when given nothing', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    expect(assistConfig()?.farms).toEqual(['kovana']);
    vi.unstubAllEnvs();
  });
});

describe('harvest photo logic', () => {
  it('sends the photo, lean settings and one short line per crop', () => {
    const req = harvestPhotoRequest('claude-sonnet-5-5', { data: 'AAAA', mediaType: 'image/jpeg' }, crops);
    expect(req).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 200, thinking: { type: 'between_tools' }, output_config: { effort: 'low' } });
    const content = req.messages[0].content as { type: string; source?: unknown; text?: string }[];
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    expect(content[1].text).toBe('Crops (id | name | local name):\n5 | Okra | भिंडी\n6 | Guava');
    expect(harvestPhotoRequest('claude-haiku-5-5', { data: 'A', mediaType: 'image/png' }, []).messages[0].content).toContainEqual({ type: 'text', text: 'Crops (id | name | local name):\n(none)' });
  });

  it('keeps only a sane weight and a crop from the list', () => {
    expect(toHarvestPhotoRead({ kg: 12.345, cropId: ' 5 ' }, crops)).toEqual({ kg: 12.35, cropId: '5' });
    expect(toHarvestPhotoRead({ kg: 0, cropId: '99' }, crops)).toEqual({ kg: null, cropId: null });
    expect(toHarvestPhotoRead({ kg: MAX_KG + 1, cropId: 5 }, crops)).toEqual({ kg: null, cropId: null });
    expect(toHarvestPhotoRead({ kg: '7', cropId: null }, crops)).toEqual({ kg: null, cropId: null });
    expect(toHarvestPhotoRead({ kg: Number.NaN }, crops)).toEqual({ kg: null, cropId: null });
    expect(toHarvestPhotoRead({ kg: 0.001 }, crops)).toEqual({ kg: null, cropId: null });
    expect(toHarvestPhotoRead(null, crops)).toEqual({ kg: null, cropId: null });
  });

  it('reserves under a cent a photo on Sonnet', () => {
    expect(harvestPhotoEstimateUsd('claude-sonnet-5-5')).toBeCloseTo(0.008, 5);
  });
});

function make() {
  const prisma = mockPrisma();
  prisma.farm.findUnique.mockResolvedValue({ slug: 'Kovana' });
  prisma.crop.findMany.mockResolvedValue([
    { id: 5n, name: 'Okra', localName: 'भिंडी' },
    { id: 6n, name: 'Guava', localName: null },
  ]);
  prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
  prisma.assistCall.count.mockResolvedValue(0);
  prisma.assistCall.create.mockResolvedValue({ id: 1n });
  const claude = { ask: vi.fn(async (..._a: unknown[]): Promise<unknown> => answer({ kg: 8.4, cropId: '5' })) };
  const svc = new AssistService(new AssistRepository(prisma as unknown as PrismaService), claude as unknown as ClaudeClient);
  return { prisma, claude, svc };
}

describe('AssistService', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    s = make();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('says whether the farm has it on', async () => {
    expect(await s.svc.status(member)).toEqual({ on: true });
    s.prisma.farm.findUnique.mockResolvedValueOnce({ slug: 'other' });
    expect(await s.svc.status(member)).toEqual({ on: false });
    s.prisma.farm.findUnique.mockResolvedValueOnce(null);
    expect(await s.svc.status(member)).toEqual({ on: false });
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await s.svc.status(member)).toEqual({ on: false });
  });

  it('reads the photo against the farm’s harvest crops and records the cost', async () => {
    const out = await s.svc.harvestPhoto(member, { data: 'AAAA', mediaType: 'image/jpeg' }, NOW);
    expect(out).toEqual({ kg: 8.4, cropId: '5' });
    expect(s.prisma.crop.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: FARM, active: true, category: { not: 'TREE' } } }));
    // Month and day are India days.
    expect(s.prisma.assistCall.aggregate).toHaveBeenCalledWith({ where: { createdAt: { gte: new Date('2026-12-01T00:00:00Z') } }, _sum: { costUsd: true } });
    expect(s.prisma.assistCall.count).toHaveBeenCalledWith({ where: { userId: 'u1', createdAt: { gte: new Date('2026-12-04T18:30:00Z') } } });
    expect(s.prisma.assistCall.create).toHaveBeenCalledWith({ data: { farmId: FARM, userId: 'u1', kind: 'harvest-photo', costUsd: 0.0043 }, select: { id: true } });
  });

  it('answers nulls when Claude stops early, still counting the cost', async () => {
    s.claude.ask.mockResolvedValueOnce(answer({ kg: 3 }, 'refusal'));
    expect(await s.svc.harvestPhoto(member, { data: 'A', mediaType: 'image/png' }, NOW)).toEqual({ kg: null, cropId: null });
    expect(s.prisma.assistCall.create).toHaveBeenCalled();
  });

  it('refuses when off for the farm', async () => {
    s.prisma.farm.findUnique.mockResolvedValueOnce({ slug: 'other' });
    const err = await s.svc.harvestPhoto(member, { data: 'A', mediaType: 'image/jpeg' }, NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).getResponse()).toEqual({ code: 'ASSIST_OFF', message: ASSIST_OFF_MESSAGE });
    expect(s.claude.ask).not.toHaveBeenCalled();
  });

  it('stops at the monthly budget and the daily limit', async () => {
    s.prisma.assistCall.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '2.995' } });
    const budget = (await s.svc.harvestPhoto(member, { data: 'A', mediaType: 'image/jpeg' }, NOW).catch((e: unknown) => e)) as HttpException;
    expect(budget.getStatus()).toBe(429);
    expect(budget.getResponse()).toEqual({ code: 'ASSIST_LIMIT', message: ASSIST_BUDGET_MESSAGE });

    s.prisma.assistCall.count.mockResolvedValueOnce(60);
    const daily = (await s.svc.harvestPhoto(member, { data: 'A', mediaType: 'image/jpeg' }, NOW).catch((e: unknown) => e)) as HttpException;
    expect(daily.getResponse()).toEqual({ code: 'ASSIST_LIMIT', message: ASSIST_DAILY_MESSAGE });
    expect(s.claude.ask).not.toHaveBeenCalled();
  });

  it('uses the current time by default', async () => {
    await s.svc.harvestPhoto(member, { data: 'A', mediaType: 'image/jpeg' });
    expect(s.claude.ask).toHaveBeenCalled();
  });
});

describe('AssistController', () => {
  it('passes the farm and the photo on', async () => {
    const svc = { status: vi.fn(async () => ({ on: true })), harvestPhoto: vi.fn(async () => ({ kg: 1, cropId: null })) };
    const c = new AssistController(svc as unknown as AssistService);
    expect(await c.status(member)).toEqual({ on: true });
    expect(await c.harvestPhoto(member, { image: 'AAAA', mediaType: 'image/webp' })).toEqual({ kg: 1, cropId: null });
    expect(svc.harvestPhoto).toHaveBeenCalledWith(member, { data: 'AAAA', mediaType: 'image/webp' });
  });
});

describe('HarvestPhotoDto', () => {
  it('takes a base64 photo of a known type', async () => {
    expect((await check(HarvestPhotoDto, { image: 'QUJD+/9=', mediaType: 'image/jpeg' })).errors).toHaveLength(0);
  });

  it('refuses other types, data URLs and oversized photos', async () => {
    expect((await check(HarvestPhotoDto, { image: 'QUJD', mediaType: 'image/heic' })).properties).toEqual(['mediaType']);
    expect((await check(HarvestPhotoDto, { image: 'data:image/jpeg;base64,QUJD', mediaType: 'image/jpeg' })).properties).toEqual(['image']);
    expect((await check(HarvestPhotoDto, { image: 'A'.repeat(MAX_IMAGE_CHARS + 1), mediaType: 'image/jpeg' })).properties).toEqual(['image']);
  });
});
