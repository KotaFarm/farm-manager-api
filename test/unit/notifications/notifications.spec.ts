import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const later = vi.hoisted(() => ({ waitUntil: vi.fn() }));
vi.mock('@vercel/functions', () => later);
const reported = vi.hoisted(() => ({ reportError: vi.fn(async () => undefined) }));
vi.mock('../../../src/common/monitoring/errors', () => reported);

import {
  NotificationsService,
  NOTE_CHARS,
  expenseMessage,
  harvestMessage,
  rupees,
  saleMessage,
} from '../../../src/modules/notifications/notifications.service';
import { NotificationsRepository } from '../../../src/modules/notifications/notifications.repository';
import { NotificationsController } from '../../../src/modules/notifications/notifications.controller';
import { EXPO_BATCH, EXPO_PUSH_URL, sendExpoPush } from '../../../src/modules/notifications/expo-push';
import { runLater } from '../../../src/modules/notifications/background';
import { PushDeviceDto } from '../../../src/modules/notifications/dto/push-device.dto';
import { rolesWith } from '../../../src/common/auth/permissions';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const TOKEN = 'ExponentPushToken[abc-123_X]';
const memberCtx: FarmContext = { farmId: 'f1', role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };
const workerCtx: FarmContext = { farmId: 'f1', role: 'worker', permissions: [], principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' } };

const harvest = { id: 5n, crop: { name: 'Tomato' }, weightKg: 12.5, enteredByLabel: 'Ramesh' };
const sale = { id: 7n, amountInr: 1250, quantityKg: 10, crop: { name: 'Tomato' }, customer: { name: 'Sharma' }, enteredByLabel: 'Gagan' };

/** Lets the work handed to waitUntil finish. */
async function settle() {
  const p = later.waitUntil.mock.calls.at(-1)?.[0] as Promise<unknown>;
  await p;
}

function okFetch(tickets: unknown[] = []) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: tickets }) }) as unknown as Response);
}

beforeEach(() => {
  later.waitUntil.mockReset();
  reported.reportError.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('rolesWith', () => {
  it('finds Owners and Managers (and their old names) for harvests and sales', () => {
    expect(rolesWith('field:write').sort()).toEqual(['admin', 'manager', 'owner', 'supervisor']);
    expect(rolesWith('sales:write').sort()).toEqual(['admin', 'manager', 'owner', 'supervisor']);
  });
});

describe('messages', () => {
  it('says what was harvested and by whom, and opens Harvest', () => {
    expect(harvestMessage(harvest)).toEqual({
      title: 'New harvest',
      body: 'Tomato · 12.5 kg · by Ramesh',
      data: { url: '/harvests', kind: 'harvest', id: '5' },
      sound: 'default',
    });
  });

  it('says how much a sale was for, what, to whom and by whom, and opens that sale', () => {
    expect(saleMessage(sale)).toMatchObject({
      title: 'New sale',
      body: '₹1,250 · Tomato 10 kg · Sharma · by Gagan',
      data: { url: '/sales?sale=7', kind: 'sale', id: '7' },
    });
  });

  it('leaves out what a walk-in sale does not have', () => {
    expect(saleMessage({ ...sale, crop: null, quantityKg: null, customer: null }).body).toBe('₹1,250 · by Gagan');
    expect(saleMessage({ ...sale, crop: null }).body).toBe('₹1,250 · 10 kg · Sharma · by Gagan');
  });

  it('says what an expense was, what changed and who did it, and opens that expense', () => {
    const e = { id: 9n, amountInr: 1500, category: 'fuel', notes: '  Diesel for the pump ', paid: true, enteredByLabel: 'Ajay', editedByLabel: null };
    const label = (k: string) => k.toUpperCase();
    expect(expenseMessage(e, 'added', label)).toEqual({
      title: 'New expense',
      body: '₹1,500 · FUEL · Diesel for the pump · by Ajay',
      data: { url: '/expenses?expense=9', kind: 'expense', id: '9' },
      sound: 'default',
    });
    expect(expenseMessage(e, 'changed', label).body).toBe('₹1,500 · FUEL · Diesel for the pump · by Ajay');
    expect(expenseMessage({ ...e, editedByLabel: 'Gagan', paid: false, notes: null }, 'changed', label)).toMatchObject({
      title: 'Expense changed', body: '₹1,500 · FUEL · to pay · by Gagan',
    });
    expect(expenseMessage({ ...e, notes: '   ' }, 'deleted', label)).toMatchObject({
      title: 'Expense deleted', body: '₹1,500 · FUEL', data: { url: '/expenses', id: '9' },
    });
    const long = expenseMessage({ ...e, notes: 'x'.repeat(100) }, 'added', label).body.split(' · ')[2];
    expect(long).toHaveLength(NOTE_CHARS);
    expect(long.endsWith('…')).toBe(true);
  });

  it('writes rupees the Indian way', () => {
    expect(rupees(125000.5)).toBe('₹1,25,000.5');
  });
});

describe('sendExpoPush', () => {
  it('sends in batches of 100 and returns phones that removed the app', async () => {
    const tokens = Array.from({ length: EXPO_BATCH + 1 }, (_, i) => `ExponentPushToken[${i}]`);
    const doFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const batch = JSON.parse(init.body as string) as { to: string }[];
      const data = batch.map((m) =>
        m.to === 'ExponentPushToken[100]'
          ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
          : m.to === 'ExponentPushToken[3]'
            ? { status: 'error', details: { error: 'MessageRateExceeded' } }
            : { status: 'ok' },
      );
      return { ok: true, status: 200, json: async () => ({ data }) } as unknown as Response;
    });
    const gone = await sendExpoPush(tokens.map((to) => ({ to, title: 't', body: 'b' })), {}, doFetch as unknown as typeof fetch);
    expect(doFetch).toHaveBeenCalledTimes(2);
    expect(doFetch.mock.calls[0][0]).toBe(EXPO_PUSH_URL);
    expect((doFetch.mock.calls[0][1].headers as Record<string, string>).Authorization).toBeUndefined();
    expect(gone).toEqual(['ExponentPushToken[100]']);
  });

  it('sends the Expo access token when set, and fails on a refused call', async () => {
    const doFetch = vi.fn(async () => ({ ok: false, status: 401 }) as unknown as Response);
    await expect(
      sendExpoPush([{ to: TOKEN, title: 't', body: 'b' }], { EXPO_ACCESS_TOKEN: ' key ' }, doFetch as unknown as typeof fetch),
    ).rejects.toThrow('Expo push answered 401');
    expect((doFetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ Authorization: 'Bearer key' });
  });

  it('copes with an answer without tickets, and uses the real fetch by default', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    expect(await sendExpoPush([{ to: TOKEN, title: 't', body: 'b' }])).toEqual([]);
  });
});

describe('runLater', () => {
  it('hands the work to waitUntil and reports a failure instead of throwing', async () => {
    runLater(async () => {
      throw new Error('boom');
    });
    expect(later.waitUntil).toHaveBeenCalledTimes(1);
    await settle();
    expect(reported.reportError).toHaveBeenCalledWith(new Error('boom'));
  });
});

describe('NotificationsService', () => {
  function make(tokens: string[] = [TOKEN]) {
    const repo = {
      upsertDevice: vi.fn(async () => ({ token: TOKEN, harvests: true, sales: false })),
      deleteDevice: vi.fn(async () => ({ count: 1 })),
      deleteTokens: vi.fn(async () => ({ count: 1 })),
      tokensFor: vi.fn(async () => tokens),
      tokensOf: vi.fn(async () => tokens),
    };
    return { repo, svc: new NotificationsService(repo as unknown as NotificationsRepository) };
  }

  it('registers a phone for the signed-in person', async () => {
    const { repo, svc } = make();
    await svc.saveDevice('u1', { token: TOKEN, platform: 'ios', sales: false });
    expect(repo.upsertDevice).toHaveBeenCalledWith({ userId: 'u1', token: TOKEN, platform: 'ios', sales: false });
  });

  it('forgets only this person’s phone', async () => {
    const { repo, svc } = make();
    expect(await svc.removeDevice('u1', TOKEN)).toBeUndefined();
    expect(repo.deleteDevice).toHaveBeenCalledWith('u1', TOKEN);
    repo.deleteDevice.mockResolvedValueOnce({ count: 0 });
    expect(await svc.removeDevice('u1', TOKEN)).toBeUndefined();
  });

  it('tells Owners and Managers about a harvest, never the person who added it, and drops dead phones', async () => {
    const { repo, svc } = make();
    const fetchMock = okFetch([{ status: 'error', details: { error: 'DeviceNotRegistered' } }]);
    vi.stubGlobal('fetch', fetchMock);
    svc.newHarvest(memberCtx, harvest);
    await settle();
    expect(repo.tokensFor).toHaveBeenCalledWith('f1', rolesWith('field:write'), 'harvests', 'u1');
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent).toEqual([{ to: TOKEN, ...harvestMessage(harvest) }]);
    expect(repo.deleteTokens).toHaveBeenCalledWith([TOKEN]);
  });

  it('tells everyone when a worker added it, and sends sales to the sales topic', async () => {
    const { repo, svc } = make();
    vi.stubGlobal('fetch', okFetch([{ status: 'ok' }]));
    svc.newSale(workerCtx, sale);
    await settle();
    expect(repo.tokensFor).toHaveBeenCalledWith('f1', rolesWith('sales:write'), 'sales', undefined);
    expect(repo.deleteTokens).not.toHaveBeenCalled();
  });

  it('sends expense changes to the expenses topic of people who may add expenses', async () => {
    const { repo, svc } = make();
    vi.stubGlobal('fetch', okFetch([{ status: 'ok' }]));
    const e = { id: 9n, amountInr: 1500, category: 'fuel', notes: null, paid: true, enteredByLabel: 'Ajay', editedByLabel: null };
    svc.expenseChanged(memberCtx, e, 'deleted', (k) => k);
    await settle();
    expect(repo.tokensFor).toHaveBeenCalledWith('f1', rolesWith('sales:write'), 'expenses', 'u1');
  });

  it('tells named people about a task, never the one doing it, and skips the call when nobody is left', async () => {
    const { repo, svc } = make();
    const fetchMock = okFetch([{ status: 'error', details: { error: 'DeviceNotRegistered' } }]);
    vi.stubGlobal('fetch', fetchMock);
    const msg = { title: 'New task', body: 'Fix the drip', data: { url: '/owner' }, sound: 'default' as const };
    svc.toPeople(memberCtx, ['u2', 'u1', 'u2'], msg);
    await settle();
    expect(repo.tokensOf).toHaveBeenCalledWith(['u2']);
    expect(repo.deleteTokens).toHaveBeenCalledWith([TOKEN]);
    svc.toPeople(memberCtx, ['u1'], msg);
    svc.toPeople(workerCtx, ['u3'], msg);
    await settle();
    expect(repo.tokensOf).toHaveBeenCalledTimes(2);
    expect(repo.tokensOf).toHaveBeenLastCalledWith(['u3']);
  });

  it('sends nothing to people with no phone registered', async () => {
    const { repo, svc } = make([]);
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    svc.toPeople(memberCtx, ['u2'], { title: 'Task done', body: 'x', data: {} });
    await settle();
    expect(repo.tokensOf).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing when nobody wants it', async () => {
    const { svc } = make([]);
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    svc.newHarvest(memberCtx, harvest);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('NotificationsRepository', () => {
  function make() {
    const prisma = mockPrisma();
    return { prisma, repo: new NotificationsRepository(prisma as unknown as PrismaService) };
  }

  it('adds a phone with both switches on, or updates it (moving it to whoever signed in)', async () => {
    const { prisma, repo } = make();
    await repo.upsertDevice({ userId: 'u1', token: TOKEN, platform: 'ios' });
    // A worker who had this phone stops getting their weekly message.
    expect(prisma.workerPushDevice.deleteMany).toHaveBeenCalledWith({ where: { token: TOKEN } });
    expect(prisma.pushDevice.upsert).toHaveBeenCalledWith({
      where: { token: TOKEN },
      create: { userId: 'u1', token: TOKEN, platform: 'ios', harvests: true, sales: true, expenses: true },
      update: { userId: 'u1', platform: 'ios', harvests: undefined, sales: undefined, expenses: undefined },
      select: { token: true, harvests: true, sales: true, expenses: true },
    });
    await repo.upsertDevice({ userId: 'u1', token: TOKEN, platform: 'ios', harvests: false, sales: false, expenses: false });
    expect(prisma.pushDevice.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ harvests: false, sales: false, expenses: false }) }),
    );
  });

  it('deletes by person and token, or dead tokens', async () => {
    const { prisma, repo } = make();
    await repo.deleteDevice('u1', TOKEN);
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1', token: TOKEN } });
    await repo.deleteTokens([TOKEN]);
    expect(prisma.pushDevice.deleteMany).toHaveBeenLastCalledWith({ where: { token: { in: [TOKEN] } } });
  });

  it('finds every phone of named people, without a query for nobody', async () => {
    const { prisma, repo } = make();
    prisma.pushDevice.findMany.mockResolvedValue([{ token: TOKEN }]);
    expect(await repo.tokensOf(['u2'])).toEqual([TOKEN]);
    expect(prisma.pushDevice.findMany).toHaveBeenCalledWith({ where: { userId: { in: ['u2'] } }, select: { token: true } });
    expect(await repo.tokensOf([])).toEqual([]);
    expect(prisma.pushDevice.findMany).toHaveBeenCalledTimes(1);
  });

  it('finds tokens of the farm’s members with those roles and the topic on, in one query', async () => {
    const { prisma, repo } = make();
    prisma.pushDevice.findMany.mockResolvedValue([{ token: TOKEN }]);
    expect(await repo.tokensFor('f1', ['owner'], 'sales', 'u1')).toEqual([TOKEN]);
    expect(prisma.pushDevice.findMany).toHaveBeenCalledWith({
      where: { sales: true, userId: { not: 'u1' }, user: { memberships: { some: { farmId: 'f1', role: { in: ['owner'] } } } } },
      select: { token: true },
    });
    await repo.tokensFor('f1', ['owner'], 'harvests');
    expect(prisma.pushDevice.findMany).toHaveBeenLastCalledWith({
      where: { harvests: true, user: { memberships: { some: { farmId: 'f1', role: { in: ['owner'] } } } } },
      select: { token: true },
    });
  });
});

describe('NotificationsController', () => {
  it('passes the signed-in person to the service', async () => {
    const svc = { saveDevice: vi.fn(async () => ({})), removeDevice: vi.fn(async () => ({ deleted: true })) };
    const c = new NotificationsController(svc as unknown as NotificationsService);
    const dto = { token: TOKEN, platform: 'android' as const };
    await c.save({ id: 'u1' }, dto);
    expect(svc.saveDevice).toHaveBeenCalledWith('u1', dto);
    await c.remove({ id: 'u1' }, TOKEN);
    expect(svc.removeDevice).toHaveBeenCalledWith('u1', TOKEN);
  });
});

describe('PushDeviceDto', () => {
  it('takes an Expo token, a phone platform and optional switches', async () => {
    expect((await check(PushDeviceDto, { token: TOKEN, platform: 'ios', harvests: false, expenses: true })).properties).toEqual([]);
    expect((await check(PushDeviceDto, { token: 'ExpoPushToken[x]', platform: 'android' })).properties).toEqual([]);
  });

  it('refuses anything else', async () => {
    expect((await check(PushDeviceDto, { token: 'https://evil.example', platform: 'ios' })).properties).toEqual(['token']);
    expect((await check(PushDeviceDto, { token: TOKEN, platform: 'web' })).properties).toEqual(['platform']);
    expect((await check(PushDeviceDto, { token: TOKEN, platform: 'ios', sales: 'yes' })).properties).toEqual(['sales']);
    expect((await check(PushDeviceDto, { token: TOKEN, platform: 'ios', expenses: 1 })).properties).toEqual(['expenses']);
  });
});
