import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import {
  DEFAULT_MONTHLY_CODES,
  CodeLoginService,
  RESEND_SECONDS,
  monthlyCodes,
} from '../../../src/modules/workers/code-login.service';
import { LoginCodesRepository } from '../../../src/modules/workers/login-codes.repository';
import { PhoneTokenError, type FirebasePhone } from '../../../src/common/auth/firebase-phone';
import type { WorkersRepository } from '../../../src/modules/workers/workers.repository';
import type { WorkersService } from '../../../src/modules/workers/workers.service';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

const WORKER_ID = '4ae9c286-f850-4c62-9706-1f0c3ab0935c';
const farm = { id: 'f1', name: 'Kovana', slug: 'kovana' };
const NOW = new Date('2026-12-10T10:00:00Z');

function setup() {
  const worker = { id: WORKER_ID, farmId: 'f1', active: true, name: 'Ramesh', phone: '+919876543210' as string | null, tokenVersion: 0, permissions: null };
  const workers = {
    farmFor: vi.fn(async () => ({ farm, open: false })),
    session: vi.fn(async () => ({ token: 't' })),
  };
  const workerRepo = { findById: vi.fn(async () => worker), recordCodeLogin: vi.fn() };
  const codes = {
    reserve: vi.fn(async () => ({ id: 7n, createdAt: NOW })),
    usage: vi.fn(async () => ({ workerHour: 1, workerDay: 1, farmDay: 1, month: 1, previousAt: null as Date | null })),
    drop: vi.fn(),
    latestOpen: vi.fn(async () => ({ id: 7n }) as { id: bigint } | null),
    markUsed: vi.fn(async () => true),
  };
  const firebase = { enabled: vi.fn(() => true), verifiedPhone: vi.fn(async () => '+919876543210') };
  const svc = new CodeLoginService(
    workers as unknown as WorkersService,
    workerRepo as unknown as WorkersRepository,
    codes as unknown as LoginCodesRepository,
    firebase as unknown as FirebasePhone,
  );
  return { svc, worker, workers, workerRepo, codes, firebase };
}

const ask = { joinCode: 'ABCD-EFGH', workerId: WORKER_ID };
const signIn = { ...ask, idToken: 'id.token.sig' };

async function errorOf(p: Promise<unknown>) {
  const e = (await p.catch((x) => x)) as HttpException;
  return { status: e.getStatus(), ...(e.getResponse() as { code: string; message: string }) };
}

describe('CodeLoginService — asking for a code', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    t = setup();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('counts the request first, then answers the saved number (never a typed one) for Firebase to text', async () => {
    expect(await t.svc.send(ask)).toEqual({
      phone: '+919876543210',
      sentTo: '••••3210',
      expiresAt: new Date(NOW.getTime() + 10 * 60_000),
      resendAfterSeconds: RESEND_SECONDS,
    });
    expect(t.codes.reserve).toHaveBeenCalledWith('f1', WORKER_ID, expect.any(Date));
    expect(t.codes.usage).toHaveBeenCalledWith('f1', WORKER_ID, 7n, {
      hour: new Date(NOW.getTime() - 3600_000),
      day: new Date(NOW.getTime() - 86400_000),
      month: new Date('2026-12-01T00:00:00Z'),
      prune: new Date(NOW.getTime() - 40 * 86400_000),
    });
  });

  it('503 SMS_OFF when not set up, before anything is looked up', async () => {
    t.firebase.enabled.mockReturnValue(false);
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ status: 503, code: 'SMS_OFF' });
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ status: 503, code: 'SMS_OFF' });
    expect(t.workers.farmFor).not.toHaveBeenCalled();
  });

  it('unknown, turned-off or other-farm workers are refused like a PIN login', async () => {
    t.workerRepo.findById.mockResolvedValueOnce(null as never);
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ status: 401, code: 'UNKNOWN_WORKER' });
    t.workerRepo.findById.mockResolvedValueOnce({ ...t.worker, active: false });
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ code: 'UNKNOWN_WORKER' });
    t.workerRepo.findById.mockResolvedValueOnce({ ...t.worker, farmId: 'f2' });
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ code: 'UNKNOWN_WORKER' });
    expect(t.codes.reserve).not.toHaveBeenCalled();
  });

  it('400 NO_PHONE when the owner saved no number', async () => {
    t.workerRepo.findById.mockResolvedValueOnce({ ...t.worker, phone: null });
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ status: 400, code: 'NO_PHONE' });
    expect(t.codes.reserve).not.toHaveBeenCalled();
  });

  const limits: [string, Record<string, unknown>, RegExp][] = [
    ['a code a moment ago', { previousAt: new Date(NOW.getTime() - 30_000) }, /just sent/],
    ['4 this hour', { workerHour: 4 }, /this hour/],
    ['11 today for the worker', { workerDay: 11 }, /today/],
    ['51 today on the farm', { farmDay: 51 }, /today/],
    ['over the monthly cap', { month: DEFAULT_MONTHLY_CODES + 1 }, /this month/],
  ];
  for (const [name, use, message] of limits) {
    it(`429 CODE_LIMIT for ${name}; the refused request is not counted and no number is given`, async () => {
      t.codes.usage.mockResolvedValueOnce({ workerHour: 1, workerDay: 1, farmDay: 1, month: 1, previousAt: null, ...use });
      const e = await errorOf(t.svc.send(ask));
      expect(e).toMatchObject({ status: 429, code: 'CODE_LIMIT' });
      expect(e.message).toMatch(message);
      expect(t.codes.drop).toHaveBeenCalledWith(7n);
    });
  }

  it('without a farm code the worker must type their own number, and only the saved one gets an answer', async () => {
    t.workers.farmFor.mockResolvedValue({ farm, open: true });
    const open = { farm: 'kovana', workerId: WORKER_ID };
    expect(await errorOf(t.svc.send(open))).toMatchObject({ status: 400, code: 'TYPE_PHONE' });
    expect(await errorOf(t.svc.send({ ...open, phone: '  ' }))).toMatchObject({ code: 'TYPE_PHONE' });
    expect(t.codes.reserve).not.toHaveBeenCalled();
    // A wrong number still counts (and can't be used to sign in).
    expect(await errorOf(t.svc.send({ ...open, phone: '98765 00000' }))).toMatchObject({ status: 400, code: 'WRONG_PHONE' });
    expect(t.codes.reserve).toHaveBeenCalledTimes(1);
    expect(t.codes.markUsed).toHaveBeenCalledWith(7n, NOW);
    expect(t.codes.drop).not.toHaveBeenCalled();
    expect(await t.svc.send({ ...open, phone: '98765 43210' })).toMatchObject({ phone: '+919876543210', sentTo: '••••3210' });
  });

  it('a code over a minute ago is fine', async () => {
    t.codes.usage.mockResolvedValueOnce({ workerHour: 2, workerDay: 2, farmDay: 2, month: 2, previousAt: new Date(NOW.getTime() - 61_000) });
    await expect(t.svc.send(ask)).resolves.toMatchObject({ sentTo: '••••3210' });
  });

  it('SMS_MONTHLY_CODES sets the monthly cap; junk keeps the default', async () => {
    vi.stubEnv('SMS_MONTHLY_CODES', '5');
    expect(monthlyCodes()).toBe(5);
    t.codes.usage.mockResolvedValueOnce({ workerHour: 1, workerDay: 1, farmDay: 1, month: 6, previousAt: null });
    expect(await errorOf(t.svc.send(ask))).toMatchObject({ code: 'CODE_LIMIT' });
    vi.stubEnv('SMS_MONTHLY_CODES', '0');
    expect(monthlyCodes()).toBe(0);
    for (const v of ['', 'lots', '-1', '2.5']) {
      vi.stubEnv('SMS_MONTHLY_CODES', v);
      expect(monthlyCodes()).toBe(DEFAULT_MONTHLY_CODES);
    }
  });
});

describe('CodeLoginService — signing in with the code', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("Firebase's token for the worker's own number gives the same login as a PIN, and uses the request up", async () => {
    expect(await t.svc.login(signIn)).toEqual({ token: 't' });
    expect(t.firebase.verifiedPhone).toHaveBeenCalledWith('id.token.sig');
    expect(t.codes.markUsed).toHaveBeenCalledWith(7n, expect.any(Date));
    expect(t.workerRepo.recordCodeLogin).toHaveBeenCalledWith(WORKER_ID);
    expect(t.workers.session).toHaveBeenCalledWith(t.worker, farm);
  });

  it('a bad or old token, or one for another number, is BAD_PHONE_TOKEN; other errors pass on', async () => {
    t.firebase.verifiedPhone.mockRejectedValueOnce(new PhoneTokenError('old'));
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ status: 401, code: 'BAD_PHONE_TOKEN' });
    t.firebase.verifiedPhone.mockResolvedValueOnce('+15552345678');
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ code: 'BAD_PHONE_TOKEN' });
    t.workerRepo.findById.mockResolvedValueOnce({ ...t.worker, phone: null });
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ code: 'BAD_PHONE_TOKEN' });
    t.firebase.verifiedPhone.mockRejectedValueOnce(new Error('bug'));
    await expect(t.svc.login(signIn)).rejects.toThrow('bug');
    expect(t.workers.session).not.toHaveBeenCalled();
  });

  it('unknown workers are refused before the token is looked at', async () => {
    t.workerRepo.findById.mockResolvedValueOnce(null as never);
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ code: 'UNKNOWN_WORKER' });
    expect(t.firebase.verifiedPhone).not.toHaveBeenCalled();
  });

  it('no request in the last 10 minutes, or one already used: CODE_EXPIRED', async () => {
    t.codes.latestOpen.mockResolvedValueOnce(null);
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ status: 401, code: 'CODE_EXPIRED' });
    t.codes.markUsed.mockResolvedValueOnce(false);
    expect(await errorOf(t.svc.login(signIn))).toMatchObject({ code: 'CODE_EXPIRED' });
    expect(t.workers.session).not.toHaveBeenCalled();
  });
});

describe('LoginCodesRepository', () => {
  it('reserves, counts, drops, finds the open request and uses it up', async () => {
    const prisma = mockPrisma();
    const repo = new LoginCodesRepository(prisma as unknown as PrismaService);
    const at = new Date();
    await repo.reserve('f1', 'w1', at);
    expect(prisma.loginCode.create).toHaveBeenCalledWith({
      data: { farmId: 'f1', workerId: 'w1', expiresAt: at }, select: { id: true, createdAt: true },
    });

    prisma.loginCode.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    prisma.loginCode.findFirst.mockResolvedValueOnce({ createdAt: at });
    const since = { hour: at, day: at, month: at, prune: at };
    expect(await repo.usage('f1', 'w1', 7n, since)).toEqual({ workerHour: 1, workerDay: 2, farmDay: 3, month: 4, previousAt: at });
    expect(prisma.loginCode.findFirst).toHaveBeenCalledWith({
      where: { workerId: 'w1', id: { not: 7n } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true },
    });
    expect(prisma.loginCode.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: at } } });
    prisma.loginCode.findFirst.mockResolvedValueOnce(null);
    expect((await repo.usage('f1', 'w1', 7n, since)).previousAt).toBeNull();

    await repo.drop(7n);
    expect(prisma.loginCode.deleteMany).toHaveBeenLastCalledWith({ where: { id: 7n } });
    await repo.latestOpen('w1', at);
    expect(prisma.loginCode.findFirst).toHaveBeenLastCalledWith({
      where: { workerId: 'w1', usedAt: null, expiresAt: { gt: at } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    prisma.loginCode.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await repo.markUsed(7n, at)).toBe(true);
    expect(prisma.loginCode.updateMany).toHaveBeenLastCalledWith({ where: { id: 7n, usedAt: null }, data: { usedAt: at } });
    expect(await repo.markUsed(7n, at)).toBe(false);
  });
});
