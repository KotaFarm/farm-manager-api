import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import {
  ConflictException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  LOCK_MINUTES,
  MAX_FAILED_PINS,
  lockMinutes,
  WorkersService,
} from '../../../src/modules/workers/workers.service';
import { WorkersRepository } from '../../../src/modules/workers/workers.repository';
import { WorkersController } from '../../../src/modules/workers/workers.controller';
import { WorkerAuthController } from '../../../src/modules/workers/worker-auth.controller';
import {
  CreateWorkerDto,
  DeviceSetupDto,
  LinkGoogleDto,
  UpdateWorkerDto,
  WorkerLoginDto,
} from '../../../src/modules/workers/dto/worker.dto';
import { hashJoinCode, hashPin } from '../../../src/common/auth/secrets';
import type { WorkerTokenService } from '../../../src/common/auth/worker-token.service';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const farm = { id: 'f1', name: 'Kovana', slug: 'kovana' };
const WORKER_ID = '4ae9c286-f850-4c62-9706-1f0c3ab0935c';
const unique = Object.assign(new Error('dup'), { code: 'P2002' });

const CODE_DATE = new Date('2026-12-01T00:00:00Z');

function repoMock() {
  return {
    list: vi.fn(),
    listActive: vi.fn(async () => [{ id: WORKER_ID, name: 'Ramesh' }]),
    findById: vi.fn(),
    findInFarm: vi.fn(),
    create: vi.fn(async (_f: string, name: string, _hash: string, _digits: number, _permissions?: string[], _email?: string | null) => ({
      id: WORKER_ID, name, active: true, permissions: null as unknown, email: null as string | null, authUserId: null as string | null,
    })),
    findForGoogle: vi.fn(),
    findWithFarm: vi.fn(),
    linkGoogle: vi.fn(async () => ({ id: WORKER_ID, name: 'Ramesh', active: true, permissions: null, email: 'r@gmail.com', authUserId: 'u1' })),
    update: vi.fn(async () => ({ id: WORKER_ID, name: 'Ramesh', active: true })),
    reservePinTry: vi.fn(async () => true),
    lock: vi.fn(),
    recordLogin: vi.fn(),
    upsertJoinCode: vi.fn(async () => ({ createdAt: CODE_DATE })),
    findJoinCode: vi.fn(),
    findFarmByJoinCode: vi.fn(async () => farm),
  };
}

describe('WorkersService — owner side', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: WorkersService;
  beforeEach(() => {
    repo = repoMock();
    svc = new WorkersService(repo as unknown as WorkersRepository, {} as WorkerTokenService);
  });

  it('lists workers with "locked" and "old short PIN" flags', async () => {
    repo.list.mockResolvedValue([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, pinDigits: null },
      { id: 'b', name: 'B', active: true, lastLoginAt: null, lockedUntil: new Date(Date.now() + 60000), pinDigits: 4 },
      { id: 'c', name: 'C', active: false, lastLoginAt: null, lockedUntil: new Date(Date.now() - 60000), pinDigits: 6 },
    ]);
    const list = await svc.list('f1');
    expect(list.map((w) => w.locked)).toEqual([false, true, false]);
    expect(list.map((w) => w.shortPin)).toEqual([false, true, false]); // unknown length isn't flagged
  });

  it('creates a worker with a hashed PIN (never the PIN itself)', async () => {
    expect(await svc.create('f1', { name: ' Ramesh ', pin: '135790' })).toEqual({
      id: WORKER_ID, name: 'Ramesh', active: true, permissions: ['field:write'], email: null, googleLinked: false,
    });
    const [, name, pinHash, digits] = repo.create.mock.calls[0];
    expect(name).toBe('Ramesh');
    expect(pinHash).toMatch(/^scrypt\$/);
    expect(digits).toBe(6);
  });

  it('saves Field access for a worker (from older apps too), and lists it', async () => {
    repo.create.mockResolvedValueOnce({ id: WORKER_ID, name: 'Sita', active: true, permissions: ['field:read'], email: null, authUserId: null });
    const made = await svc.create('f1', { name: 'Sita', pin: '135790', permissions: ['harvests:read', 'sales:write'] });
    expect(made.permissions).toEqual(['field:read']);
    expect(repo.create.mock.calls[0][4]).toEqual(['field:read']); // saved clean: Field only
    repo.findInFarm.mockResolvedValueOnce({ id: WORKER_ID });
    await svc.update('f1', WORKER_ID, { permissions: ['plantings'] }); // old name from an older app
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, expect.objectContaining({ permissions: ['field:write'], bumpTokenVersion: false }));
    repo.list.mockResolvedValueOnce([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, permissions: ['harvests:read', 'sales:write'] },
    ]);
    expect((await svc.list('f1'))[0].permissions).toEqual(['field:read']); // never more than Field
  });

  it('reports duplicate names, and passes other errors on', async () => {
    repo.create.mockRejectedValueOnce(unique);
    await expect(svc.create('f1', { name: 'R', pin: '135790' })).rejects.toBeInstanceOf(ConflictException);
    repo.create.mockRejectedValueOnce(new Error('db'));
    await expect(svc.create('f1', { name: 'R', pin: '135790' })).rejects.toThrow('db');
  });

  it('updating: 404 for other farms', async () => {
    repo.findInFarm.mockResolvedValueOnce(null);
    await expect(svc.update('f1', 'x', {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('a new PIN logs the worker out everywhere and clears any lock', async () => {
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID });
    await svc.update('f1', WORKER_ID, { pin: '567890', name: ' New ' });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, expect.objectContaining({
      name: 'New', bumpTokenVersion: true, clearLock: true, pinHash: expect.stringMatching(/^scrypt\$/), pinDigits: 6,
    }));
  });

  it('deactivating logs out; reactivating or renaming does not', async () => {
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID });
    await svc.update('f1', WORKER_ID, { active: false });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({
      active: false, bumpTokenVersion: true, clearLock: false, pinHash: undefined,
    }));
    await svc.update('f1', WORKER_ID, { active: true });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ bumpTokenVersion: false }));
  });

  it('update reports duplicate names, and passes other errors on', async () => {
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID });
    repo.update.mockRejectedValueOnce(unique);
    await expect(svc.update('f1', WORKER_ID, { name: 'X' })).rejects.toBeInstanceOf(ConflictException);
    repo.update.mockRejectedValueOnce(new Error('db'));
    await expect(svc.update('f1', WORKER_ID, { name: 'X' })).rejects.toThrow('db');
  });

  it('saves a worker\'s Gmail in lower case, lists it with the Google link', async () => {
    await svc.create('f1', { name: 'R', pin: '135790', email: ' Ramesh@Gmail.com ' });
    expect(repo.create.mock.calls[0][5]).toBe('ramesh@gmail.com');
    await svc.create('f1', { name: 'R', pin: '135790', email: '' });
    expect(repo.create.mock.calls[1][5]).toBeNull();
    repo.list.mockResolvedValue([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, email: 'a@gmail.com', authUserId: 'u1' },
    ]);
    expect(await svc.list('f1')).toEqual([expect.objectContaining({ email: 'a@gmail.com', googleLinked: true })]);
  });

  it('changing the Gmail drops the old Google link; the same Gmail changes nothing', async () => {
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID, email: 'old@gmail.com' });
    await svc.update('f1', WORKER_ID, { email: 'New@gmail.com' });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ email: 'new@gmail.com' }));
    await svc.update('f1', WORKER_ID, { email: 'old@gmail.com' });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ email: undefined }));
    await svc.update('f1', WORKER_ID, { email: '' });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ email: null }));
  });

  it('a Gmail another worker uses is reported as such', async () => {
    const dupEmail = Object.assign(new Error('dup'), { code: 'P2002', meta: { target: ['farm_id', 'email'] } });
    repo.create.mockRejectedValueOnce(dupEmail);
    await expect(svc.create('f1', { name: 'R', pin: '1234', email: 'a@gmail.com' })).rejects.toThrow(/already uses this Gmail/);
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID, email: null });
    repo.update.mockRejectedValueOnce(dupEmail);
    await expect(svc.update('f1', WORKER_ID, { email: 'a@gmail.com' })).rejects.toThrow(/already uses this Gmail/);
  });

  it('regenerates the join code, storing it readable and hashed for lookup', async () => {
    const result = await svc.regenerateJoinCode('f1');
    expect(result).toEqual({ code: expect.stringMatching(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/), createdAt: CODE_DATE });
    expect(repo.upsertJoinCode).toHaveBeenCalledWith('f1', result.code, hashJoinCode(result.code));
  });

  it('shows the current join code', async () => {
    repo.findJoinCode.mockResolvedValueOnce({ code: 'ABCD-EFGH', createdAt: CODE_DATE });
    expect(await svc.getJoinCode('f1')).toEqual({ code: 'ABCD-EFGH', createdAt: CODE_DATE });
    expect(repo.findJoinCode).toHaveBeenCalledWith('f1');
  });

  it('reports no readable code when none exists or it was made hash-only', async () => {
    repo.findJoinCode.mockResolvedValueOnce(null);
    expect(await svc.getJoinCode('f1')).toEqual({ code: null, createdAt: null });
    repo.findJoinCode.mockResolvedValueOnce({ code: null, createdAt: CODE_DATE });
    expect(await svc.getJoinCode('f1')).toEqual({ code: null, createdAt: CODE_DATE });
  });
});

describe('WorkersService — PIN login', () => {
  let repo: ReturnType<typeof repoMock>;
  let tokens: { sign: ReturnType<typeof vi.fn> };
  let svc: WorkersService;
  let pinHash: string;

  beforeEach(async () => {
    repo = repoMock();
    tokens = { sign: vi.fn(async () => ({ token: 'jwt', expiresAt: new Date(0) })) };
    svc = new WorkersService(repo as unknown as WorkersRepository, tokens as unknown as WorkerTokenService);
    pinHash = await hashPin('1234');
    repo.findById.mockResolvedValue({
      id: WORKER_ID, name: 'Ramesh', active: true, pinHash, lockedUntil: null, tokenVersion: 0, farmId: 'f1',
    });
  });
  afterEach(() => vi.useRealTimers());

  const login = (pin = '1234') => svc.login({ joinCode: 'abcd-efgh', workerId: WORKER_ID, pin });

  it('device setup returns the farm and its active workers', async () => {
    expect(await svc.deviceSetup('abcd efgh')).toEqual({ farm, workers: [{ id: WORKER_ID, name: 'Ramesh' }] });
    expect(repo.findFarmByJoinCode).toHaveBeenCalledWith(hashJoinCode('ABCDEFGH'));
  });

  it('unknown farm codes are rejected', async () => {
    repo.findFarmByJoinCode.mockResolvedValueOnce(null as never);
    await expect(svc.deviceSetup('nope')).rejects.toThrow('Unknown farm code');
  });

  it('the right PIN logs in and resets failures', async () => {
    expect(await login()).toEqual({
      token: 'jwt', expiresAt: new Date(0), worker: { id: WORKER_ID, name: 'Ramesh' }, farm,
      permissions: ['field:write'],
    });
    expect(repo.recordLogin).toHaveBeenCalledWith(WORKER_ID, 4); // remembers the PIN's length (an old 4-digit one here)
  });

  it('unknown or deactivated workers cannot log in', async () => {
    repo.findById.mockResolvedValueOnce(null);
    await expect(login()).rejects.toThrow('Unknown worker');
    repo.findById.mockResolvedValueOnce({ id: WORKER_ID, active: false, farmId: 'f1' });
    await expect(login()).rejects.toThrow('Unknown worker');
    repo.findById.mockResolvedValueOnce({ id: WORKER_ID, active: true, pinHash, farmId: 'other-farm' });
    await expect(login()).rejects.toThrow('Unknown worker');
  });

  it('a wrong PIN says how many tries are left', async () => {
    const w = await repo.findById(WORKER_ID);
    repo.findById.mockResolvedValueOnce(w).mockResolvedValueOnce({ ...w, failedPinAttempts: 1 });
    await expect(login('0000')).rejects.toThrow(`Wrong PIN — ${MAX_FAILED_PINS - 1} tries left`);
    repo.findById.mockResolvedValueOnce(w).mockResolvedValueOnce({ ...w, failedPinAttempts: MAX_FAILED_PINS - 1 });
    await expect(login('0000')).rejects.toThrow('Wrong PIN — 1 try left');
    expect(repo.reservePinTry).toHaveBeenCalledWith(WORKER_ID, MAX_FAILED_PINS);
    expect(repo.lock).not.toHaveBeenCalled();
  });

  it(`locks for ${LOCK_MINUTES} minutes after ${MAX_FAILED_PINS} wrong PINs`, async () => {
    const w = await repo.findById(WORKER_ID);
    repo.findById.mockResolvedValueOnce(w).mockResolvedValueOnce({ ...w, failedPinAttempts: MAX_FAILED_PINS });
    const err = await login('0000').catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.message).toBe(`Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.`);
    const until: Date = repo.lock.mock.calls[0][1];
    expect(Math.round((until.getTime() - Date.now()) / 60000)).toBe(LOCK_MINUTES);
  });

  it('each lock in a row lasts longer: 15 min, 30, 1 h … up to a day', async () => {
    expect([0, 1, 2, 3].map(lockMinutes)).toEqual([15, 30, 60, 120]);
    expect(lockMinutes(7)).toBe(24 * 60);
    expect(lockMinutes(500)).toBe(24 * 60);
    const w = await repo.findById(WORKER_ID);
    repo.findById.mockResolvedValueOnce(w).mockResolvedValueOnce({ ...w, failedPinAttempts: MAX_FAILED_PINS, pinLockouts: 2 });
    const err = await login('0000').catch((e) => e);
    expect(err.message).toBe('Too many wrong PINs. Try again in 60 minutes.');
    const until: Date = repo.lock.mock.calls[0][1];
    expect(Math.round((until.getTime() - Date.now()) / 60000)).toBe(60);
  });

  it('a worker gone mid-login counts as out of tries', async () => {
    const w = await repo.findById(WORKER_ID);
    repo.findById.mockResolvedValueOnce(w).mockResolvedValueOnce(null);
    await expect(login('0000')).rejects.toThrow('Too many wrong PINs');
    expect(repo.lock).toHaveBeenCalled();
  });

  it('no tries left (parallel guesses used them up): refused before the PIN is checked', async () => {
    repo.reservePinTry.mockResolvedValueOnce(false);
    const err = await login().catch((e) => e);
    expect(err.getStatus()).toBe(429);
    expect(err.message).toBe(`Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.`);
    expect(tokens.sign).not.toHaveBeenCalled();
    expect(repo.recordLogin).not.toHaveBeenCalled();
  });

  it('while locked, even the right PIN is refused', async () => {
    repo.findById.mockResolvedValueOnce({
      id: WORKER_ID, active: true, pinHash, lockedUntil: new Date(Date.now() + 30_000), farmId: 'f1',
    });
    await expect(login()).rejects.toThrow('Try again in 1 minute.');
    expect(tokens.sign).not.toHaveBeenCalled();
  });

  it('an expired lock no longer blocks', async () => {
    repo.findById.mockResolvedValueOnce({
      id: WORKER_ID, name: 'Ramesh', active: true, pinHash, lockedUntil: new Date(Date.now() - 1000), farmId: 'f1',
    });
    await expect(login()).resolves.toEqual(expect.objectContaining({ token: 'jwt' }));
  });

  it('an unknown farm code is refused before the PIN is ever checked', async () => {
    repo.findFarmByJoinCode.mockResolvedValueOnce(null as never);
    await expect(login()).rejects.toThrow('Unknown farm code');
    expect(repo.reservePinTry).not.toHaveBeenCalled();
    expect(tokens.sign).not.toHaveBeenCalled();
  });
});

describe('WorkersService — Google sign-in for workers', () => {
  let repo: ReturnType<typeof repoMock>;
  let tokens: { sign: ReturnType<typeof vi.fn>; verify: ReturnType<typeof vi.fn> };
  let svc: WorkersService;
  const ramesh = {
    id: WORKER_ID, name: 'Ramesh', active: true, farmId: 'f1', tokenVersion: 2, permissions: null,
    email: null as string | null, authUserId: null, farm,
  };

  beforeEach(() => {
    repo = repoMock();
    tokens = {
      sign: vi.fn(async () => ({ token: 'jwt', expiresAt: new Date(0) })),
      verify: vi.fn(async () => ({ workerId: WORKER_ID, farmId: 'f1', version: 2 })),
    };
    svc = new WorkersService(repo as unknown as WorkersRepository, tokens as unknown as WorkerTokenService);
  });

  it('a linked Google account gets the same login as a PIN', async () => {
    repo.findForGoogle.mockResolvedValue([{ ...ramesh, email: 'ramesh@gmail.com' }]);
    const res = await svc.googleLogin({ id: 'u1', email: 'Ramesh@Gmail.com' });
    expect(repo.findForGoogle).toHaveBeenCalledWith('u1', 'ramesh@gmail.com');
    expect(repo.linkGoogle).toHaveBeenCalledWith(WORKER_ID, 'u1', null); // owner's Gmail kept
    expect(res).toEqual({
      token: 'jwt', expiresAt: new Date(0), worker: { id: WORKER_ID, name: 'Ramesh' }, farm, permissions: ['field:write'],
    });
  });

  it('fills in the Gmail when the worker had none', async () => {
    repo.findForGoogle.mockResolvedValue([ramesh]);
    await svc.googleLogin({ id: 'u1', email: 'r@gmail.com' });
    expect(repo.linkGoogle).toHaveBeenCalledWith(WORKER_ID, 'u1', 'r@gmail.com');
  });

  it('an account with no worker is refused (owners use their own sign-in)', async () => {
    repo.findForGoogle.mockResolvedValue([]);
    await expect(svc.googleLogin({ id: 'u9' })).rejects.toThrow(/isn't linked to a worker/);
    expect(repo.findForGoogle).toHaveBeenCalledWith('u9', null);
  });

  it('Link Google after a PIN login', async () => {
    repo.findById.mockResolvedValue(ramesh);
    expect(await svc.linkGoogle({ id: 'u1', email: 'R@gmail.com' }, 'worker-jwt')).toEqual(
      expect.objectContaining({ id: WORKER_ID, googleLinked: true, email: 'r@gmail.com' }),
    );
    expect(tokens.verify).toHaveBeenCalledWith('worker-jwt');
    expect(repo.linkGoogle).toHaveBeenCalledWith(WORKER_ID, 'u1', 'r@gmail.com');
    await svc.linkGoogle({ id: 'u1' }, 'worker-jwt');
    expect(repo.linkGoogle).toHaveBeenLastCalledWith(WORKER_ID, 'u1', null);
  });

  it('Link Google refuses old, other-farm or turned-off logins', async () => {
    for (const w of [null, { ...ramesh, active: false }, { ...ramesh, farmId: 'f2' }, { ...ramesh, tokenVersion: 3 }]) {
      repo.findById.mockResolvedValueOnce(w);
      await expect(svc.linkGoogle({ id: 'u1' }, 'worker-jwt')).rejects.toBeInstanceOf(UnauthorizedException);
    }
    expect(repo.linkGoogle).not.toHaveBeenCalled();
  });

  it('Link Google: an account already on another worker, and other errors', async () => {
    repo.findById.mockResolvedValue(ramesh);
    repo.linkGoogle.mockRejectedValueOnce(unique);
    await expect(svc.linkGoogle({ id: 'u1' }, 'worker-jwt')).rejects.toThrow(/already linked to another worker/);
    repo.linkGoogle.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.linkGoogle({ id: 'u1' }, 'worker-jwt')).rejects.toThrow('db down');
  });
});

describe('WorkersService — renewing a worker login', () => {
  const worker = { id: WORKER_ID, name: 'Ramesh', active: true, farmId: 'f1', tokenVersion: 2, permissions: ['field:read'], farm: { ...farm, isActive: true } };
  const ctx = { farmId: 'f1', role: 'worker', permissions: [], principal: { kind: 'worker', workerId: WORKER_ID, name: 'Ramesh' } } as unknown as FarmContext;
  let repo: ReturnType<typeof repoMock>;
  let tokens: { sign: ReturnType<typeof vi.fn> };
  let svc: WorkersService;

  beforeEach(() => {
    repo = repoMock();
    tokens = { sign: vi.fn(async () => ({ token: 'fresh', expiresAt: new Date(1) })) };
    svc = new WorkersService(repo as unknown as WorkersRepository, tokens as unknown as WorkerTokenService);
  });

  it('gives a working login a fresh token with today’s permissions', async () => {
    repo.findWithFarm.mockResolvedValue(worker);
    expect(await svc.renew(ctx)).toEqual({
      token: 'fresh', expiresAt: new Date(1), worker: { id: WORKER_ID, name: 'Ramesh' },
      farm: { id: 'f1', name: 'Kovana', slug: 'kovana' }, permissions: ['field:read'],
    });
    expect(repo.findWithFarm).toHaveBeenCalledWith(WORKER_ID);
    expect(tokens.sign).toHaveBeenCalledWith(worker);
  });

  it('refuses members, and workers removed, turned off or on a closed farm', async () => {
    const member = { ...ctx, principal: { kind: 'member', userId: 'u1' } } as FarmContext;
    await expect(svc.renew(member)).rejects.toThrow(/Only a worker login/);
    for (const w of [null, { ...worker, active: false }, { ...worker, farm: { ...worker.farm, isActive: false } }]) {
      repo.findWithFarm.mockResolvedValueOnce(w);
      await expect(svc.renew(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    }
    expect(tokens.sign).not.toHaveBeenCalled();
  });
});

describe('WorkersRepository', () => {
  let prisma: PrismaMock;
  let repo: WorkersRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new WorkersRepository(prisma as unknown as PrismaService);
  });

  it('reads workers of a farm', async () => {
    await repo.list('f1');
    expect(prisma.worker.findMany).toHaveBeenCalledWith({ where: { farmId: 'f1' }, orderBy: { name: 'asc' } });
    await repo.listActive('f1');
    expect(prisma.worker.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', active: true }, select: { id: true, name: true },
    }));
    await repo.findInFarm('f1', 'w1');
    expect(prisma.worker.findFirst).toHaveBeenCalledWith({ where: { id: 'w1', farmId: 'f1' } });
    await repo.findById('w1');
    expect(prisma.worker.findUnique).toHaveBeenCalledWith({ where: { id: 'w1' } });
    await repo.findWithFarm('w1');
    expect(prisma.worker.findUnique).toHaveBeenLastCalledWith({ where: { id: 'w1' }, include: { farm: true } });
  });

  it('writes workers', async () => {
    await repo.create('f1', 'R', 'h', 6, ['harvests']);
    expect(prisma.worker.create).toHaveBeenLastCalledWith({ data: { farmId: 'f1', name: 'R', pinHash: 'h', pinDigits: 6, permissions: ['harvests'] } });
    await repo.create('f1', 'R', 'h', 6);
    expect(prisma.worker.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'R', pinHash: 'h', pinDigits: 6 } });
    await repo.update('w1', { name: 'N', bumpTokenVersion: true, clearLock: true });
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: {
        name: 'N', pinHash: undefined, active: undefined,
        tokenVersion: { increment: 1 }, failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0,
      },
    });
    await repo.update('w1', { active: true });
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { name: undefined, pinHash: undefined, active: true, tokenVersion: undefined },
    });
  });

  it('finds and links Google accounts', async () => {
    await repo.findForGoogle('u1', 'r@gmail.com');
    expect(prisma.worker.findMany).toHaveBeenLastCalledWith({
      where: { active: true, farm: { isActive: true }, OR: [{ authUserId: 'u1' }, { email: 'r@gmail.com' }] },
      include: { farm: true },
      orderBy: { createdAt: 'asc' },
    });
    await repo.findForGoogle('u1', null);
    expect(prisma.worker.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { active: true, farm: { isActive: true }, OR: [{ authUserId: 'u1' }] },
    }));
    await repo.linkGoogle('w1', 'u1', 'r@gmail.com');
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { authUserId: 'u1', email: 'r@gmail.com', failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0, lastLoginAt: expect.any(Date) },
    });
    await repo.linkGoogle('w1', 'u1', null);
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { authUserId: 'u1', failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0, lastLoginAt: expect.any(Date) },
    });
    await repo.update('w1', { email: null });
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { name: undefined, pinHash: undefined, active: undefined, email: null, authUserId: null, tokenVersion: undefined },
    });
  });

  it('tracks PIN failures, locks and logins', async () => {
    prisma.worker.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await repo.reservePinTry('w1', 5)).toBe(true);
    expect(prisma.worker.updateMany).toHaveBeenLastCalledWith({
      where: {
        id: 'w1',
        failedPinAttempts: { lt: 5 },
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: expect.any(Date) } }],
      },
      data: { failedPinAttempts: { increment: 1 } },
    });
    expect(await repo.reservePinTry('w1', 5)).toBe(false);
    const until = new Date();
    await repo.lock('w1', until);
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' }, data: { lockedUntil: until, failedPinAttempts: 0, pinLockouts: { increment: 1 } },
    });
    await repo.recordLogin('w1', 4);
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0, pinDigits: 4, lastLoginAt: expect.any(Date) },
    });
  });

  it('stores join codes and finds farms by them', async () => {
    await repo.upsertJoinCode('f1', 'ABCD-EFGH', 'hash');
    expect(prisma.workerJoinCode.upsert).toHaveBeenCalledWith({
      where: { farmId: 'f1' },
      update: { code: 'ABCD-EFGH', codeHash: 'hash', createdAt: expect.any(Date) },
      create: { farmId: 'f1', code: 'ABCD-EFGH', codeHash: 'hash' },
    });
    await repo.findJoinCode('f1');
    expect(prisma.workerJoinCode.findUnique).toHaveBeenCalledWith({ where: { farmId: 'f1' } });
    prisma.workerJoinCode.findFirst.mockResolvedValueOnce({ farm });
    expect(await repo.findFarmByJoinCode('hash')).toBe(farm);
    expect(prisma.workerJoinCode.findFirst).toHaveBeenCalledWith({
      where: { codeHash: 'hash', farm: { isActive: true } }, include: { farm: true },
    });
    prisma.workerJoinCode.findFirst.mockResolvedValueOnce(null);
    expect(await repo.findFarmByJoinCode('nope')).toBeNull();
  });
});

describe('worker controllers', () => {
  const ctx = { farmId: 'f1', role: 'admin' } as FarmContext;
  const svc = {
    list: vi.fn(async () => 'list'),
    create: vi.fn(async () => 'created'),
    update: vi.fn(async () => 'updated'),
    regenerateJoinCode: vi.fn(async () => 'code'),
    getJoinCode: vi.fn(async () => 'current'),
    deviceSetup: vi.fn(async () => 'device'),
    login: vi.fn(async () => 'login'),
    googleLogin: vi.fn(async () => 'google'),
    linkGoogle: vi.fn(async () => 'linked'),
    renew: vi.fn(async () => 'renewed'),
  };

  it('owner endpoints use the guarded farm', async () => {
    const ctl = new WorkersController(svc as unknown as WorkersService);
    expect(await ctl.list(ctx)).toBe('list');
    expect(await ctl.create(ctx, { name: 'R', pin: '1234' })).toBe('created');
    expect(await ctl.update(ctx, WORKER_ID, { active: false })).toBe('updated');
    expect(await ctl.regenerateJoinCode(ctx)).toBe('code');
    expect(await ctl.getJoinCode(ctx)).toBe('current');
    expect(svc.update).toHaveBeenCalledWith('f1', WORKER_ID, { active: false });
  });

  it('team:read sees workers and the farm code; team:write changes them', () => {
    const reflector = new Reflector();
    const roles = (handler: keyof WorkersController) =>
      reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        WorkersController.prototype[handler],
        WorkersController,
      ]);
    expect(roles('list')).toEqual(['team:read']);
    expect(roles('create')).toEqual(['team:write']);
    expect(roles('update')).toEqual(['team:write']);
    expect(roles('getJoinCode')).toEqual(['team:read']);
    expect(roles('regenerateJoinCode')).toEqual(['team:write']);
  });

  it('worker-auth endpoints', async () => {
    const ctl = new WorkerAuthController(svc as unknown as WorkersService);
    expect(await ctl.deviceSetup({ joinCode: 'X' })).toBe('device');
    expect(await ctl.login({ joinCode: 'X', workerId: WORKER_ID, pin: '1234' })).toBe('login');
    expect(ctl.me(ctx)).toBe(ctx);
    const user = { id: 'u1', email: 'r@gmail.com' };
    expect(await ctl.google(user)).toBe('google');
    expect(await ctl.linkGoogle(user, { workerToken: 'jwt' })).toBe('linked');
    expect(svc.linkGoogle).toHaveBeenCalledWith(user, 'jwt');
    expect(await ctl.renew(ctx)).toBe('renewed');
    expect(svc.renew).toHaveBeenCalledWith(ctx);
  });
});

describe('worker DTOs', () => {
  it('new PINs are exactly 6 digits; signing in still accepts old 4- and 5-digit ones', async () => {
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234' })).properties).toEqual(['pin']);
    expect((await check(UpdateWorkerDto, { pin: '12345' })).properties).toEqual(['pin']);
    expect((await check(UpdateWorkerDto, { pin: '123456' })).errors).toHaveLength(0);
    for (const pin of ['1234', '12345', '123456']) {
      expect((await check(WorkerLoginDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID, pin })).errors).toHaveLength(0);
    }
    expect((await check(CreateWorkerDto, { name: 'R', pin: '135790', permissions: ['harvests:write', 'trees:read'] })).errors).toHaveLength(0);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '135790', permissions: ['fly:write'] })).properties).toEqual(['permissions']);
    expect((await check(UpdateWorkerDto, { permissions: ['work:read', 'work:read'] })).properties).toEqual(['permissions']);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '123456' })).errors).toHaveLength(0);
    expect((await check(CreateWorkerDto, { name: '', pin: '12a4' })).properties.sort()).toEqual(['name', 'pin']);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234567' })).properties).toEqual(['pin']);
  });

  it('a Gmail is optional, empty clears it, junk is refused', async () => {
    expect((await check(CreateWorkerDto, { name: 'R', pin: '135790', email: 'r@gmail.com' })).errors).toHaveLength(0);
    expect((await check(UpdateWorkerDto, { email: '' })).errors).toHaveLength(0);
    expect((await check(UpdateWorkerDto, { email: 'not-an-email' })).properties).toEqual(['email']);
    expect((await check(LinkGoogleDto, { workerToken: 'nope' })).properties).toEqual(['workerToken']);
    expect((await check(LinkGoogleDto, { workerToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln' })).errors).toHaveLength(0);
  });

  it('updates are all optional', async () => {
    expect((await check(UpdateWorkerDto, {})).errors).toHaveLength(0);
    expect((await check(UpdateWorkerDto, { active: 'yes' })).properties).toEqual(['active']);
  });

  it('login needs a code, a worker id and a PIN', async () => {
    expect((await check(DeviceSetupDto, { joinCode: 'ABCD-EFGH' })).errors).toHaveLength(0);
    const ok = await check(WorkerLoginDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID, pin: '1234' });
    expect(ok.errors).toHaveLength(0);
    const bad = await check(WorkerLoginDto, { joinCode: '', workerId: 'x', pin: '' });
    expect(bad.properties.sort()).toEqual(['joinCode', 'pin', 'workerId']);
  });
});
