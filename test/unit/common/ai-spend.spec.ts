import { describe, expect, it, vi } from 'vitest';
import { AI_DEFAULT_MONTHLY_USD, AiSpend, aiMonthlyCapUsd } from '../../../src/common/ai/ai-spend';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

describe('aiMonthlyCapUsd', () => {
  it('is $5 by default, or what AI_MONTHLY_USD says', () => {
    expect(aiMonthlyCapUsd({})).toBe(AI_DEFAULT_MONTHLY_USD);
    expect(aiMonthlyCapUsd({ AI_MONTHLY_USD: '8' })).toBe(8);
    expect(aiMonthlyCapUsd({ AI_MONTHLY_USD: 'lots' })).toBe(5);
  });

  it('rises when an owner raises one feature’s own cap (the December review), and only then', () => {
    expect(aiMonthlyCapUsd({ FARM_REVIEW_MONTHLY_USD: '15' })).toBe(18.5);
    expect(aiMonthlyCapUsd({ FARM_REVIEW_MONTHLY_USD: '1.5', ASSIST_MONTHLY_USD: '1', FARM_HEALTH_MONTHLY_USD: '3' })).toBe(6);
  });

  it('reads process.env when given nothing', () => {
    vi.stubEnv('AI_MONTHLY_USD', '7');
    expect(aiMonthlyCapUsd()).toBe(7);
    vi.unstubAllEnvs();
  });
});

describe('AiSpend', () => {
  it('adds up every Claude feature this month and says what is left (never below 0)', async () => {
    const prisma = mockPrisma();
    prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: '0.5' } });
    prisma.photoNote.aggregate.mockResolvedValue({ _sum: { costUsd: '3.6' } });
    prisma.farmHealthReport.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
    prisma.photoLabel.aggregate.mockResolvedValue({ _sum: { costUsd: '0' } });
    const ai = new AiSpend(prisma as unknown as PrismaService);
    const from = new Date('2026-12-01T00:00:00Z');
    expect(await ai.since(from)).toBeCloseTo(4.1);
    for (const m of [prisma.assistCall.aggregate, prisma.photoNote.aggregate, prisma.farmHealthReport.aggregate]) {
      expect(m).toHaveBeenCalledWith({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } });
    }
    expect(prisma.photoLabel.aggregate).toHaveBeenCalledWith({ where: { lookedAt: { gte: from } }, _sum: { costUsd: true } });
    expect(await ai.leftSince(from, {})).toBeCloseTo(0.9);
    expect(await ai.leftSince(from, { AI_MONTHLY_USD: '1' })).toBe(0);
    vi.stubEnv('AI_MONTHLY_USD', '10');
    expect(await ai.leftSince(from)).toBeCloseTo(5.9);
    vi.unstubAllEnvs();
    prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
    prisma.photoNote.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
    expect(await ai.since(from)).toBe(0);
  });
});
