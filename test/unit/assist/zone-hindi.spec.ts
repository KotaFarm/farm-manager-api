import type { AiSpend } from '../../../src/common/ai/ai-spend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_ZONE_LOCAL_NAME, toZoneHindi, zoneHindiEstimateUsd, zoneHindiMaxTokens, zoneHindiRequest } from '../../../src/modules/assist/zone-hindi.logic';
import { AssistRepository } from '../../../src/modules/assist/assist.repository';
import { AssistService } from '../../../src/modules/assist/assist.service';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

const FARM = '11111111-2222-3333-4444-555555555555';
const member: FarmContext = { farmId: FARM, role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };

describe('zone Hindi logic', () => {
  it('sends the numbered zone names only, with lean settings and room for each answer', () => {
    const req = zoneHindiRequest('claude-sonnet-5-5', ['Okra Field', 'Shade net']);
    expect(req.messages[0].content).toBe('1. Okra Field\n2. Shade net');
    expect(req.max_tokens).toBe(zoneHindiMaxTokens(2));
    expect(req.output_config).toMatchObject({ effort: 'low' });
  });

  it('keeps one Devanagari name per zone, in order', () => {
    expect(toZoneHindi({ names: [' भिंडी  खेत ', 'Shade net', 'क'.repeat(MAX_ZONE_LOCAL_NAME + 1), 7] }, ['a', 'b', 'c', 'd', 'e'])).toEqual(['भिंडी खेत', null, null, null, null]);
    expect(toZoneHindi(null, ['a'])).toEqual([null]);
    expect(toZoneHindi({ names: 'x' }, ['a'])).toEqual([null]);
    expect(toZoneHindi({ names: ['  '] }, ['a'])).toEqual([null]);
  });

  it('reserves well under a cent for a farm-sized list', () => {
    expect(zoneHindiEstimateUsd('claude-sonnet-5-5')).toBeLessThan(zoneHindiEstimateUsd('claude-sonnet-5-5', 20));
    expect(zoneHindiEstimateUsd('claude-sonnet-5-5', 20)).toBeLessThan(0.02);
  });
});

describe('AssistService.zoneHindi', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('asks Claude once for all names and records the cost', async () => {
    const prisma = mockPrisma();
    prisma.farm.findUnique.mockResolvedValue({ slug: 'kovana' });
    prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
    prisma.assistCall.count.mockResolvedValue(0);
    prisma.assistCall.create.mockResolvedValue({ id: 1n });
    prisma.assistCall.update.mockResolvedValue({ id: 1n });
    const msg = { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 40 }, content: [{ type: 'text', text: JSON.stringify({ names: ['भिंडी खेत', 'शेड नेट'] }) }] };
    const claude = { ask: vi.fn(async () => msg) };
    const ai = { leftSince: vi.fn(async () => 100) };
    const svc = new AssistService(new AssistRepository(prisma as unknown as PrismaService), claude as unknown as ClaudeClient, ai as unknown as AiSpend);
    expect(await svc.zoneHindi(member, ['Okra Field', 'Shade net'])).toEqual(['भिंडी खेत', 'शेड नेट']);
    expect(claude.ask).toHaveBeenCalledTimes(1);
    expect(prisma.assistCall.create).toHaveBeenCalledWith({ data: { farmId: FARM, userId: 'u1', kind: 'zone-hindi', costUsd: zoneHindiEstimateUsd('claude-sonnet-5-5', 2) }, select: { id: true } });
  });
});
