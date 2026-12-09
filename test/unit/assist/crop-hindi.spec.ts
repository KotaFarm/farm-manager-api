import type { AiSpend } from '../../../src/common/ai/ai-spend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cropHindiEstimateUsd, cropHindiRequest, toCropHindi } from '../../../src/modules/assist/crop-hindi.logic';
import { AssistRepository } from '../../../src/modules/assist/assist.repository';
import { AssistService } from '../../../src/modules/assist/assist.service';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

const FARM = '11111111-2222-3333-4444-555555555555';
const member: FarmContext = { farmId: FARM, role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };

function answer(json: unknown) {
  return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 40 }, content: [{ type: 'text', text: JSON.stringify(json) }] };
}

describe('crop Hindi logic', () => {
  it('sends only the crop words asked for, with lean settings', () => {
    const req = cropHindiRequest('claude-sonnet-5-5', { name: 'Kiwi' });
    expect(req.messages[0].content).toBe('Crop name: Kiwi\nDescription: (not asked)');
    expect(req.output_config).toMatchObject({ effort: 'low' });
    expect(cropHindiRequest('claude-sonnet-5-5', { description: 'Sweet' }).messages[0].content).toBe('Crop name: (not asked)\nDescription: Sweet');
  });

  it('keeps only Devanagari that fits, and only what was asked', () => {
    expect(toCropHindi({ localName: ' कीवी ', localDescription: 'मीठा  फल' }, { name: 'Kiwi', description: 'Sweet' })).toEqual({ localName: 'कीवी', localDescription: 'मीठा फल' });
    expect(toCropHindi({ localName: 'Kiwi', localDescription: 'मीठा' }, { name: 'Kiwi' })).toEqual({ localName: null, localDescription: null });
    expect(toCropHindi({ localName: 'क'.repeat(81), localDescription: 5 }, { name: 'K', description: 'D' })).toEqual({ localName: null, localDescription: null });
    expect(toCropHindi(null, { name: 'K' })).toEqual({ localName: null, localDescription: null });
    expect(toCropHindi({ localName: '  ' }, { name: 'K' })).toEqual({ localName: null, localDescription: null });
    expect(toCropHindi({ localName: 'कीवी', localDescription: 'मीठा' }, { description: 'Sweet' })).toEqual({ localName: null, localDescription: 'मीठा' });
  });

  it('reserves well under a cent', () => {
    expect(cropHindiEstimateUsd('claude-sonnet-5-5')).toBeLessThan(0.01);
  });
});

describe('AssistService.cropHindi', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('asks Claude, records the cost and answers the Hindi', async () => {
    const prisma = mockPrisma();
    prisma.farm.findUnique.mockResolvedValue({ slug: 'kovana' });
    prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
    prisma.assistCall.count.mockResolvedValue(0);
    prisma.assistCall.create.mockResolvedValue({ id: 1n });
    prisma.assistCall.update.mockResolvedValue({ id: 1n });
    const claude = { ask: vi.fn(async () => answer({ localName: 'कीवी', localDescription: null })) };
    const ai = { leftSince: vi.fn(async () => 100) };
    const svc = new AssistService(new AssistRepository(prisma as unknown as PrismaService), claude as unknown as ClaudeClient, ai as unknown as AiSpend);
    expect(await svc.cropHindi(member, { name: 'Kiwi' })).toEqual({ localName: 'कीवी', localDescription: null });
    expect(prisma.assistCall.create).toHaveBeenCalledWith({ data: { farmId: FARM, userId: 'u1', kind: 'crop-hindi', costUsd: cropHindiEstimateUsd('claude-sonnet-5-5') }, select: { id: true } });
    expect(prisma.assistCall.update).toHaveBeenCalled();
  });
});
