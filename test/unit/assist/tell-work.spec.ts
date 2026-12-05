import type { AiSpend } from '../../../src/common/ai/ai-spend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { MAX_HOURS, MAX_LINES, MAX_TELL_CHARS, MAX_WORKERS, tellWorkEstimateUsd, tellWorkRequest, toWorkRead } from '../../../src/modules/assist/tell-work.logic';
import { AssistRepository } from '../../../src/modules/assist/assist.repository';
import { ASSIST_DAILY_MESSAGE, AssistService } from '../../../src/modules/assist/assist.service';
import { AssistController } from '../../../src/modules/assist/assist.controller';
import { TellWorkDto } from '../../../src/modules/assist/dto/assist.dto';
import type { ClaudeClient } from '../../../src/modules/farm-health/claude.client';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const FARM = '11111111-2222-3333-4444-555555555555';
const member: FarmContext = { farmId: FARM, role: 'manager', permissions: [], principal: { kind: 'member', userId: 'u1' } };
const W1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const choices = {
  types: [
    { id: '1', name: 'Weeding', localName: 'निराई' },
    { id: '2', name: 'Irrigation', localName: null },
  ],
  zones: [{ id: '7', name: 'Okra Field' }],
  workers: [{ id: W1, name: 'Ramesh' }],
};
const TODAY = '2026-12-05';
// 5 Dec 2026, 22:00 India time.
const NOW = Date.parse('2026-12-05T16:30:00Z');

function answer(json: unknown, stop = 'end_turn') {
  return { model: 'claude-sonnet-5-5', stop_reason: stop, usage: { input_tokens: 1500, output_tokens: 80 }, content: [{ type: 'text', text: JSON.stringify(json) }] };
}

describe('tell work logic', () => {
  it('sends the lists, today and the words, with lean settings', () => {
    const req = tellWorkRequest('claude-sonnet-5-5', 'आज 3 लोगों ने भिंडी में 4 घंटे निराई की', TODAY, choices);
    expect(req).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 600, thinking: { type: 'between_tools' }, output_config: { effort: 'low' } });
    expect(req.messages[0].content).toBe(
      [
        'Work types (id | name | local name):\n1 | Weeding | निराई\n2 | Irrigation',
        'Fields (id | name):\n7 | Okra Field',
        `Workers (id | name):\n${W1} | Ramesh`,
        'Today: 2026-12-05',
        'What was said:\nआज 3 लोगों ने भिंडी में 4 घंटे निराई की',
      ].join('\n\n'),
    );
    expect(tellWorkRequest('claude-haiku-5-5', 'x', TODAY, { types: [], zones: [], workers: [] }).messages[0].content).toContain('Fields (id | name):\n(none)');
  });

  it('keeps lines with known work types, in the steppers’ range', () => {
    const out = toWorkRead(
      {
        date: '2026-12-04',
        workerId: null,
        otherWorker: ' Sita ',
        note: ' Pipe leaking ',
        lines: [
          { activityTypeId: '1', zoneId: '7', workerCount: 3, hoursEach: 4.2 },
          { activityTypeId: ' 2 ', zoneId: '99', workerCount: 0, hoursEach: null },
          { activityTypeId: '2', zoneId: null, workerCount: MAX_WORKERS + 5, hoursEach: 30 },
          { activityTypeId: '1', zoneId: null, workerCount: null, hoursEach: 0.1 },
          { activityTypeId: '42', zoneId: '7', workerCount: 1, hoursEach: 1 },
          null,
        ],
      },
      choices,
      TODAY,
    );
    expect(out).toEqual({
      date: '2026-12-04',
      workerId: null,
      otherWorker: 'Sita',
      note: 'Pipe leaking',
      lines: [
        { activityTypeId: '1', zoneId: '7', workerCount: 3, hoursEach: 4 },
        { activityTypeId: '2', zoneId: null, workerCount: 1, hoursEach: 2 },
        { activityTypeId: '2', zoneId: null, workerCount: MAX_WORKERS, hoursEach: MAX_HOURS },
        { activityTypeId: '1', zoneId: null, workerCount: 1, hoursEach: 0.5 },
      ],
    });
  });

  it('takes a registered worker over a typed name, and caps lines and lengths', () => {
    const lines = Array.from({ length: MAX_LINES + 3 }, () => ({ activityTypeId: '1', zoneId: null, workerCount: 1, hoursEach: 1 }));
    const out = toWorkRead({ date: TODAY, workerId: W1, otherWorker: 'Ramesh', note: 'n'.repeat(900), lines }, choices, TODAY);
    expect(out.workerId).toBe(W1);
    expect(out.otherWorker).toBeNull();
    expect(out.note).toHaveLength(500);
    expect(out.lines).toHaveLength(MAX_LINES);
    expect(toWorkRead({ otherWorker: 'x'.repeat(80) }, choices, TODAY).otherWorker).toHaveLength(60);
  });

  it('keeps only a recent day, never one ahead', () => {
    const d = (date: unknown) => toWorkRead({ date }, choices, TODAY).date;
    expect(d('2026-11-05')).toBe('2026-11-05');
    expect(d('2026-11-04')).toBeNull();
    expect(d('2026-12-06')).toBeNull();
    expect(d('5 Dec')).toBeNull();
    expect(d('2026-13-45')).toBeNull();
    expect(d(' ')).toBeNull();
    expect(d(7)).toBeNull();
  });

  it('answers an empty form for nothing usable', () => {
    const empty = { date: null, workerId: null, otherWorker: null, note: null, lines: [] };
    expect(toWorkRead(null, choices, TODAY)).toEqual(empty);
    expect(toWorkRead({ lines: 'weeding', workerId: 'nobody' }, choices, TODAY)).toEqual(empty);
  });

  it('reserves about a cent a request on Sonnet', () => {
    expect(tellWorkEstimateUsd('claude-sonnet-5-5')).toBeCloseTo(0.012, 5);
  });
});

function make() {
  const prisma = mockPrisma();
  prisma.farm.findUnique.mockResolvedValue({ slug: 'kovana' });
  prisma.activityType.findMany.mockResolvedValue([{ id: 1n, name: 'Weeding', localName: 'निराई' }]);
  prisma.zone.findMany.mockResolvedValue([{ id: 7n, name: 'Okra Field' }]);
  prisma.worker.findMany.mockResolvedValue([{ id: W1, name: 'Ramesh' }]);
  prisma.assistCall.aggregate.mockResolvedValue({ _sum: { costUsd: null } });
  prisma.assistCall.count.mockResolvedValue(0);
  prisma.assistCall.create.mockResolvedValue({ id: 1n });
  prisma.assistCall.update.mockResolvedValue({ id: 1n });
  const claude = {
    ask: vi.fn(async (..._a: unknown[]): Promise<unknown> =>
      answer({ date: '2026-12-05', workerId: W1, otherWorker: null, note: null, lines: [{ activityTypeId: '1', zoneId: '7', workerCount: 1, hoursEach: 3 }] }),
    ),
  };
  const ai = { leftSince: vi.fn(async (..._a: unknown[]) => 100) };
  const svc = new AssistService(new AssistRepository(prisma as unknown as PrismaService), claude as unknown as ClaudeClient, ai as unknown as AiSpend);
  return { prisma, claude, svc, ai };
}

describe('AssistService.tellWork', () => {
  let s: ReturnType<typeof make>;
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    vi.stubEnv('ASSIST_FARMS', 'kovana');
    s = make();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('fills the form from the farm’s own lists and records the cost', async () => {
    const out = await s.svc.tellWork(member, 'Ramesh ne aaj bhindi me 3 ghante nirai ki', NOW);
    expect(out).toEqual({ date: '2026-12-05', workerId: W1, otherWorker: null, note: null, lines: [{ activityTypeId: '1', zoneId: '7', workerCount: 1, hoursEach: 3 }] });
    for (const m of [s.prisma.activityType.findMany, s.prisma.zone.findMany, s.prisma.worker.findMany]) {
      expect(m).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: FARM, active: true } }));
    }
    const req = s.claude.ask.mock.calls[0][0] as { messages: { content: string }[] };
    expect(req.messages[0].content).toContain('Today: 2026-12-05');
    expect(s.prisma.assistCall.create).toHaveBeenCalledWith({ data: { farmId: FARM, userId: 'u1', kind: 'tell-work', costUsd: tellWorkEstimateUsd('claude-sonnet-5-5') }, select: { id: true } });
    expect(s.prisma.assistCall.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { costUsd: expect.any(Number) }, select: { id: true } });
  });

  it('shares the daily limit with photo reading', async () => {
    s.prisma.assistCall.count.mockImplementation(async (q: { where: { userId?: string; createdAt: { gte: Date } } }) => (q.where.userId && q.where.createdAt.gte.getTime() !== NOW - 60_000 ? 61 : 1));
    const err = (await s.svc.tellWork(member, 'weeding', NOW).catch((e: unknown) => e)) as HttpException;
    expect(err.getResponse()).toEqual({ code: 'ASSIST_LIMIT', message: ASSIST_DAILY_MESSAGE });
    expect(s.claude.ask).not.toHaveBeenCalled();
  });

  it('uses the current time by default', async () => {
    await s.svc.tellWork(member, 'weeding');
    expect(s.claude.ask).toHaveBeenCalled();
  });
});

describe('AssistController.tellWork', () => {
  it('passes the farm and the text on', async () => {
    const read = { date: null, workerId: null, otherWorker: null, note: null, lines: [] };
    const svc = { tellWork: vi.fn(async () => read) };
    const c = new AssistController(svc as unknown as AssistService);
    expect(await c.tellWork(member, { text: 'weeding' })).toBe(read);
    expect(svc.tellWork).toHaveBeenCalledWith(member, 'weeding');
  });
});

describe('TellWorkDto', () => {
  it('takes a short text, not an empty or very long one', async () => {
    expect((await check(TellWorkDto, { text: 'निराई 2 घंटे' })).errors).toHaveLength(0);
    expect((await check(TellWorkDto, { text: 'a' })).properties).toEqual(['text']);
    expect((await check(TellWorkDto, { text: 'a'.repeat(MAX_TELL_CHARS + 1) })).properties).toEqual(['text']);
  });
});
