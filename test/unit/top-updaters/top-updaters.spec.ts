import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { TopUpdatersController, WeeklyCheerCronController, WorkerPushController } from '../../../src/modules/top-updaters/top-updaters.controller';
import { WorkerPushDto } from '../../../src/modules/top-updaters/dto/worker-push.dto';
import { check } from '../../helpers/validate';
import { cheerMessage, lastWeek, LATE_SYNC_HOURS, MIN_ENTRIES, toBoard, winners, type CountRow, type Racer } from '../../../src/modules/top-updaters/top-updaters.logic';
import { TopUpdatersModule } from '../../../src/modules/top-updaters/top-updaters.module';
import { TopUpdatersRepository } from '../../../src/modules/top-updaters/top-updaters.repository';
import { CHEER_URL, racingRoles, TopUpdatersService, WORKERS_ONLY_MESSAGE } from '../../../src/modules/top-updaters/top-updaters.service';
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
    // Everyone gets their own week, winner or not.
    expect(raju.mine).toEqual({ total: 8, counts: { work: 0, harvest: 6, sale: 0, photo: 2, tree: 0, planting: 0, task: 0 } });
    expect((await service.lastWeek(worker('w2'), NOW)).mine?.total).toBe(3);
    expect((await service.lastWeek(worker('w9'), NOW)).mine).toBeNull();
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

const TOKEN = 'ExponentPushToken[abc123]';

describe('weekly "your week" message', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.CRON_SECRET;
  });

  it('says the worker\'s own week in Hindi, never a comparison', () => {
    expect(cheerMessage('Raju Meena', { total: 20, counts: { work: 14, harvest: 0, sale: 0, photo: 6, tree: 0, planting: 0, task: 0 } })).toEqual({
      title: 'शाबाश Raju! 🙏',
      body: 'पिछले हफ़्ते आपने 20 एंट्री दर्ज कीं (काम 14, फ़ोटो 6)। धन्यवाद 🙏',
    });
  });

  it('registers and forgets a worker\'s phone; members are sent to /push-devices', async () => {
    const { prisma, service } = setup([]);
    prisma.workerPushDevice.upsert.mockResolvedValue({ token: TOKEN, platform: 'android' });
    const controller = new WorkerPushController(service);
    expect(await controller.save(worker('w1'), { token: TOKEN, platform: 'android' })).toEqual({ token: TOKEN, platform: 'android' });
    // An Owner's or Manager's sign-in that had this phone stops; then it is this worker's.
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { token: TOKEN } });
    expect(prisma.workerPushDevice.upsert).toHaveBeenCalledWith({
      where: { token: TOKEN },
      create: { workerId: 'w1', farmId: 'f1', token: TOKEN, platform: 'android' },
      update: { workerId: 'w1', farmId: 'f1', platform: 'android' },
      select: { token: true, platform: true },
    });
    await controller.remove(worker('w1'), TOKEN);
    expect(prisma.workerPushDevice.deleteMany).toHaveBeenCalledWith({ where: { workerId: 'w1', token: TOKEN } });
    await expect(controller.save(manager, { token: TOKEN, platform: 'ios' })).rejects.toThrow(WORKERS_ONLY_MESSAGE);
    await expect(controller.remove(manager, TOKEN)).rejects.toThrow(WORKERS_ONLY_MESSAGE);
    expect((await check(WorkerPushDto, { token: 'nope', platform: 'web' })).properties).toEqual(['token', 'platform']);
  });

  it('on Monday sends each worker their own week, nothing for an empty week, once', async () => {
    const { prisma, service } = setup(ROWS);
    prisma.workerPushDevice.findMany.mockResolvedValue([
      { id: 1n, token: TOKEN, farmId: 'f1', workerId: 'w1', worker: { name: 'Raju' } },
      { id: 2n, token: 'ExponentPushToken[quiet]', farmId: 'f1', workerId: 'w9', worker: { name: 'Mohan' } },
      { id: 3n, token: 'ExponentPushToken[gone]', farmId: 'f1', workerId: 'w2', worker: { name: 'Kamla' } },
    ]);
    const sent: { to: string; title: string; data: { url: string } }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const batch = JSON.parse(init.body);
        sent.push(...batch);
        return { ok: true, status: 200, json: async () => ({ data: batch.map((m: { to: string }) => (m.to.includes('gone') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })) }) };
      }),
    );
    const r = await service.cheer(NOW);
    expect(sent.map((m) => [m.to, m.title, m.data.url])).toEqual([
      [TOKEN, 'शाबाश Raju! 🙏', CHEER_URL],
      ['ExponentPushToken[gone]', 'शाबाश Kamla! 🙏', CHEER_URL],
    ]);
    expect(r).toEqual({ week: '2026-12-07', phones: 3, sent: 1 });
    const monday = new Date('2026-12-07T00:00:00Z');
    expect(prisma.workerPushDevice.findMany.mock.calls[0][0].where).toEqual({ OR: [{ cheeredOn: null }, { cheeredOn: { not: monday } }], worker: { active: true } });
    expect(prisma.workerPushDevice.updateMany).toHaveBeenCalledWith({ where: { id: { in: [1n, 2n, 3n] } }, data: { cheeredOn: monday } });
    expect(prisma.workerPushDevice.deleteMany).toHaveBeenCalledWith({ where: { token: { in: ['ExponentPushToken[gone]'] } } });
  });

  it('with no phones, or nobody with entries, sends and marks nothing', async () => {
    const { prisma, service } = setup([]);
    prisma.workerPushDevice.findMany.mockResolvedValue([]);
    expect(await service.cheer(NOW)).toEqual({ week: '2026-12-07', phones: 0, sent: 0 });
    expect(prisma.workerPushDevice.updateMany).not.toHaveBeenCalled();
    prisma.workerPushDevice.findMany.mockResolvedValue([{ id: 4n, token: TOKEN, farmId: 'f2', workerId: 'w1', worker: { name: 'Raju' } }]);
    expect(await service.cheer(NOW)).toEqual({ week: '2026-12-07', phones: 1, sent: 0 });
    expect(prisma.workerPushDevice.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.workerPushDevice.deleteMany).not.toHaveBeenCalled();
  });

  it('runs only for Vercel cron with the secret', async () => {
    const { prisma, service } = setup([]);
    prisma.workerPushDevice.findMany.mockResolvedValue([]);
    const cron = new WeeklyCheerCronController(service);
    expect(() => cron.run('Bearer x')).toThrow('Not Found');
    process.env.CRON_SECRET = 'cron-secret';
    expect(() => cron.run('Bearer wrong')).toThrow('Unauthorized');
    expect(await cron.run('Bearer cron-secret')).toMatchObject({ phones: 0 });
  });
});
