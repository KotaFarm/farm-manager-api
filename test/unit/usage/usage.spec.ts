import { describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { UsageService, USAGE_KEEP_DAYS } from '../../../src/modules/usage/usage.service';
import { UsageRepository } from '../../../src/modules/usage/usage.repository';
import { UsageController } from '../../../src/modules/usage/usage.controller';
import { UsageModule } from '../../../src/modules/usage/usage.module';
import { UsageBatchDto, UsageQueryDto } from '../../../src/modules/usage/dto/usage.dto';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const NOW = new Date('2026-12-04T10:00:00Z');
const member: FarmContext = { farmId: 'f1', role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };
const worker: FarmContext = { farmId: 'f1', role: 'worker', permissions: [], principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' } };

function setup() {
  const prisma = mockPrisma();
  prisma.usageEvent.createMany.mockResolvedValue({ count: 0 });
  prisma.usageEvent.deleteMany.mockResolvedValue({ count: 0 });
  prisma.$queryRaw.mockResolvedValue([]);
  const repo = new UsageRepository(prisma as unknown as PrismaService);
  return { prisma, repo, service: new UsageService(repo) };
}

const screen = { id: 'evt_000001', kind: 'screen' as const, name: 'owner-add-work', ms: 4200, screen: 'ignored', at: '2026-12-04T09:00:00Z' };
const action = { id: 'evt_000002', kind: 'action' as const, name: 'save:work', screen: 'owner-add-work', ms: 99, at: '2026-12-04T09:00:04Z' };

describe('UsageService.record', () => {
  it("saves a member's events with who, what, where and when, skipping repeats", async () => {
    const { prisma, service } = setup();
    await service.record(member, { events: [screen, action], platform: 'android', appVersion: '1.4.0' }, NOW);
    const { data, skipDuplicates } = prisma.usageEvent.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data).toEqual([
      { farmId: 'f1', userId: 'u1', workerId: null, clientId: 'evt_000001', kind: 'screen', name: 'owner-add-work', screen: null, ms: 4200, at: new Date(screen.at), platform: 'android', appVersion: '1.4.0' },
      { farmId: 'f1', userId: 'u1', workerId: null, clientId: 'evt_000002', kind: 'action', name: 'save:work', screen: 'owner-add-work', ms: null, at: new Date(action.at), platform: 'android', appVersion: '1.4.0' },
    ]);
  });

  it("saves a worker's events under the worker, with no screen or time when not sent", async () => {
    const { prisma, service } = setup();
    await service.record(worker, { events: [{ ...screen, ms: undefined }, { ...action, screen: undefined }] }, NOW);
    const { data } = prisma.usageEvent.createMany.mock.calls[0][0];
    expect(data.map((r: { userId: string | null; workerId: string | null; ms: number | null; screen: string | null; platform: string | null; appVersion: string | null }) => [r.userId, r.workerId, r.ms, r.screen, r.platform, r.appVersion])).toEqual([
      [null, 'w1', null, null, null, null],
      [null, 'w1', null, null, null, null],
    ]);
  });

  it('drops events from a wrong clock and prunes old ones', async () => {
    const { prisma, service } = setup();
    await service.record(member, { events: [{ ...screen, at: '2026-12-06T10:00:00Z' }, { ...screen, at: '2026-10-01T10:00:00Z' }] }, NOW);
    expect(prisma.usageEvent.createMany).not.toHaveBeenCalled();
    expect(prisma.usageEvent.deleteMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', at: { lt: new Date(NOW.getTime() - USAGE_KEEP_DAYS * 86_400_000) } },
    });
  });

  it('uses the current time by default', async () => {
    const { prisma, service } = setup();
    await service.record(member, { events: [{ ...screen, at: new Date().toISOString() }] });
    expect(prisma.usageEvent.createMany).toHaveBeenCalled();
  });
});

describe('UsageService.summary', () => {
  it('adds up per person and per screen / action for this farm since the period start', async () => {
    const { prisma, service } = setup();
    const person = { key: 'member:u1', label: 'Gagan', kind: 'member', lastAt: NOW, activeDays: 3, screens: 10, actions: 2, minutes: 4.5 };
    const count = { kind: 'screen', name: 'owner', screen: null, count: 10, people: 1, minutes: 4.5 };
    prisma.$queryRaw.mockResolvedValueOnce([person]).mockResolvedValueOnce([count]);
    const since = new Date(NOW.getTime() - 7 * 86_400_000);
    expect(await service.summary(member, 7, NOW)).toEqual({ days: 7, since, people: [person], events: [count] });
    for (const call of (prisma.$queryRaw as unknown as { mock: { calls: unknown[][] } }).mock.calls) {
      const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
      expect(strings.join('?')).toContain('FROM usage_events u');
      expect(values).toEqual(['f1', since]);
    }
  });

  it('looks back 30 days by default', async () => {
    const { service } = setup();
    const out = await service.summary(member);
    expect(out.days).toBe(30);
  });
});

describe('UsageController', () => {
  it('records for the caller and answers the summary to Owners only', async () => {
    const { service } = setup();
    const record = vi.spyOn(service, 'record').mockResolvedValue();
    const summary = vi.spyOn(service, 'summary').mockResolvedValue({ days: 30, since: NOW, people: [], events: [] });
    const c = new UsageController(service);
    await c.record(worker, { events: [] });
    expect(record).toHaveBeenCalledWith(worker, { events: [] });
    await c.summary(member, { days: 7 });
    expect(summary).toHaveBeenCalledWith(member, 7);
    const r = new Reflector();
    expect(r.get(PERMISSIONS_KEY, UsageController.prototype.summary)).toEqual(['setup:write']);
    expect(r.get(MEMBERS_ONLY_KEY, UsageController.prototype.summary)).toBe(true);
    expect(r.get(PERMISSIONS_KEY, UsageController.prototype.record)).toBeUndefined();
    expect(UsageModule).toBeDefined();
  });
});

describe('usage DTOs', () => {
  it('accepts fixed names and refuses typed text, long visits and big batches', async () => {
    expect((await check(UsageBatchDto, { events: [screen, action], platform: 'web', appVersion: '1.0.0' })).errors).toEqual([]);
    const bad = await check(UsageBatchDto, { events: [{ ...screen, name: 'Ramesh 3 kg tomato' }], platform: 'windows' });
    expect(bad.properties.sort()).toEqual(['events', 'platform']);
    expect((await check(UsageBatchDto, { events: [{ ...screen, ms: 7 * 3_600_000 }] })).properties).toEqual(['events']);
    expect((await check(UsageBatchDto, { events: [{ ...action, id: 'x' }] })).properties).toEqual(['events']);
    expect((await check(UsageBatchDto, { events: Array.from({ length: 201 }, () => screen) })).properties).toEqual(['events']);
  });

  it('reads days from the query string', async () => {
    expect((await check(UsageQueryDto, { days: '7' })).instance.days).toBe(7);
    expect((await check(UsageQueryDto, { days: '400' })).properties).toEqual(['days']);
  });
});
