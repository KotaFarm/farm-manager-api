import { describe, expect, it, type Mock } from 'vitest';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { TopUpdatersController } from '../../../src/modules/top-updaters/top-updaters.controller';
import { lastWeek, LATE_SYNC_HOURS, MIN_ENTRIES, toBoard, winners, type CountRow, type Racer } from '../../../src/modules/top-updaters/top-updaters.logic';
import { TopUpdatersModule } from '../../../src/modules/top-updaters/top-updaters.module';
import { TopUpdatersRepository } from '../../../src/modules/top-updaters/top-updaters.repository';
import { racingRoles, TopUpdatersService } from '../../../src/modules/top-updaters/top-updaters.service';
import { mockPrisma } from '../../helpers/mocks';

// Thursday 17 Dec 2026, 11:45 AM in India.
const NOW = new Date('2026-12-17T06:15:00Z');
const owner: FarmContext = { farmId: 'f1', role: 'owner', permissions: ['field:write', 'setup:write'], principal: { kind: 'member', userId: 'o1' } };
const manager: FarmContext = { farmId: 'f1', role: 'manager', permissions: ['field:write'], principal: { kind: 'member', userId: 'm1' } };
const worker = (workerId: string): FarmContext => ({ farmId: 'f1', role: 'worker', permissions: ['field:write'], principal: { kind: 'worker', workerId, name: 'x' } });

function setup(rows: CountRow[]) {
  const prisma = mockPrisma();
  prisma.$queryRaw.mockResolvedValue(rows);
  prisma.worker.findMany.mockResolvedValue([
    { id: 'w1', name: 'Raju' },
    { id: 'w2', name: 'Kamla' },
  ]);
  prisma.farmMembership.findMany.mockResolvedValue([{ user: { id: 'm1', fullName: 'Suresh Kumar', email: 's@x.com' } }]);
  const service = new TopUpdatersService(new TopUpdatersRepository(prisma as unknown as PrismaService));
  return { prisma, service };
}

const ROWS: CountRow[] = [
  { who: 'w:w1', kind: 'harvest', n: 6 },
  { who: 'w:w1', kind: 'photo', n: 2 },
  { who: 'w:w2', kind: 'work', n: 3 },
  { who: 'm:m1', kind: 'sale', n: 4 },
  { who: 'm:m1', kind: 'task', n: 1 },
  // The Owner (not a racing member) and someone gone: left out.
  { who: 'm:o1', kind: 'sale', n: 40 },
  { who: 'w:gone', kind: 'work', n: 40 },
];

describe('lastWeek', () => {
  it('is Monday to Sunday of the week before, India time, with a few hours for late syncs', () => {
    const w = lastWeek(NOW.getTime());
    expect(w.from.toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-12-13T00:00:00.000Z');
    // Monday 14 Dec 00:00 IST = 13 Dec 18:30 UTC, plus the late-sync hours.
    expect(w.savedBefore.getTime()).toBe(Date.parse('2026-12-13T18:30:00Z') + LATE_SYNC_HOURS * 3_600_000);
  });

  it("counts India's Monday: at 1 AM Monday in India (Sunday in UTC) last week is the one just ended", () => {
    expect(lastWeek(Date.parse('2026-12-13T19:30:00Z')).from.toISOString()).toBe('2026-12-07T00:00:00.000Z');
  });
});

describe('toBoard / winners', () => {
  const racers: Racer[] = [
    { who: 'w:a', id: 'a', name: 'Asha', kind: 'worker' },
    { who: 'w:b', id: 'b', name: 'Babu', kind: 'worker' },
  ];

  it('adds up each kind, ignores unknown kinds and people not racing, most first and then by name', () => {
    const board = toBoard(
      [
        { who: 'w:b', kind: 'work', n: 2 },
        { who: 'w:a', kind: 'work', n: 1 },
        { who: 'w:a', kind: 'harvest', n: 1 },
        { who: 'w:a', kind: 'expense', n: 9 },
        { who: 'w:z', kind: 'work', n: 9 },
      ],
      racers,
    );
    expect(board.map((s) => [s.name, s.total])).toEqual([
      ['Asha', 2],
      ['Babu', 2],
    ]);
    expect(board[0].counts).toEqual({ work: 1, harvest: 1, sale: 0, photo: 0, tree: 0, planting: 0, task: 0 });
  });

  it('shares the trophy on a tie and gives none below the minimum', () => {
    const tie = toBoard(
      [
        { who: 'w:a', kind: 'work', n: MIN_ENTRIES },
        { who: 'w:b', kind: 'harvest', n: MIN_ENTRIES },
      ],
      racers,
    );
    expect(winners(tie, 'worker').map((s) => s.name)).toEqual(['Asha', 'Babu']);
    expect(winners(toBoard([{ who: 'w:a', kind: 'work', n: MIN_ENTRIES - 1 }], racers), 'worker')).toEqual([]);
    expect(winners([], 'manager')).toEqual([]);
  });
});

describe('TopUpdatersService.lastWeek', () => {
  it("names one worker and one Manager to the Owner", async () => {
    const { prisma, service } = setup(ROWS);
    const r = await service.lastWeek(owner, NOW);
    expect(r.from).toBe('2026-12-07');
    expect(r.to).toBe('2026-12-13');
    expect(r.workers.map((s) => [s.name, s.total])).toEqual([['Raju', 8]]);
    expect(r.managers.map((s) => [s.name, s.kind, s.total, s.counts.sale])).toEqual([['Suresh Kumar', 'manager', 5, 4]]);
    expect(r.me).toBeNull();
    // Workers must be active and of this farm; members only of racing roles (never the Owner).
    expect(prisma.worker.findMany).toHaveBeenCalledWith({ where: { farmId: 'f1', active: true, id: { in: ['w1', 'w2', 'gone'] } }, select: { id: true, name: true } });
    const members = prisma.farmMembership.findMany.mock.calls[0][0];
    expect(members.where).toEqual({ farmId: 'f1', userId: { in: ['m1', 'o1'] }, role: { in: racingRoles() } });
    // Last week's days and the late-sync cut-off go into the one counting query.
    const args = (prisma.$queryRaw as unknown as Mock).mock.calls[0].slice(1);
    expect(args).toContain('f1');
    expect(args).toContainEqual(new Date('2026-12-07T00:00:00Z'));
  });

  it("gives the winner their own trophy as `me`, and tells nobody else who won", async () => {
    const { service } = setup(ROWS);
    const raju = await service.lastWeek(worker('w1'), NOW);
    expect(raju.me?.name).toBe('Raju');
    expect(raju).toMatchObject({ workers: [], managers: [] });
    expect(await service.lastWeek(worker('w2'), NOW)).toMatchObject({ workers: [], managers: [], me: null });
    expect((await service.lastWeek(manager, NOW)).me?.name).toBe('Suresh Kumar');
    expect((await service.lastWeek(worker('w2'), NOW)).me).toBeNull();
  });

  it('asks for no names when nobody saved anything', async () => {
    const { prisma, service } = setup([]);
    const r = await service.lastWeek(owner, NOW);
    expect(r).toMatchObject({ workers: [], managers: [], me: null });
    expect(prisma.worker.findMany).not.toHaveBeenCalled();
    expect(prisma.farmMembership.findMany).not.toHaveBeenCalled();
  });

  it('keeps Owners out of the race: only roles that add field work but do not run the farm', () => {
    expect(racingRoles()).toContain('manager');
    expect(racingRoles()).not.toContain('owner');
    expect(racingRoles()).not.toContain('admin');
    expect(racingRoles()).not.toContain('viewer');
  });
});

describe('TopUpdatersController', () => {
  it('needs field:read (workers too) and answers the service', async () => {
    const { service } = setup([]);
    const controller = new TopUpdatersController(service);
    expect(new Reflector().get(PERMISSIONS_KEY, TopUpdatersController.prototype.get)).toEqual(['field:read']);
    expect((await controller.get(owner)).from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(TopUpdatersModule).toBeDefined();
  });
});
