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
  WorkersService,
} from '../../../src/modules/workers/workers.service';
import { WorkersRepository } from '../../../src/modules/workers/workers.repository';
import { WorkersController } from '../../../src/modules/workers/workers.controller';
import { WorkerAuthController } from '../../../src/modules/workers/worker-auth.controller';
import {
  CreateWorkerDto,
  DeviceSetupDto,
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
    create: vi.fn(async (_f: string, name: string, _hash: string, _permissions?: string[]) => ({
      id: WORKER_ID, name, active: true, permissions: null as unknown,
    })),
    update: vi.fn(async () => ({ id: WORKER_ID, name: 'Ramesh', active: true })),
    incrementFailedPin: vi.fn(),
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

  it('lists workers with a "locked" flag', async () => {
    repo.list.mockResolvedValue([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null },
      { id: 'b', name: 'B', active: true, lastLoginAt: null, lockedUntil: new Date(Date.now() + 60000) },
      { id: 'c', name: 'C', active: false, lastLoginAt: null, lockedUntil: new Date(Date.now() - 60000) },
    ]);
    expect((await svc.list('f1')).map((w) => w.locked)).toEqual([false, true, false]);
  });

  it('creates a worker with a hashed PIN (never the PIN itself)', async () => {
    expect(await svc.create('f1', { name: ' Ramesh ', pin: '1234' })).toEqual({
      id: WORKER_ID, name: 'Ramesh', active: true, permissions: ['work:write', 'harvests:write'],
    });
    const [, name, pinHash] = repo.create.mock.calls[0];
    expect(name).toBe('Ramesh');
    expect(pinHash).toMatch(/^scrypt\$/);
  });

  it('saves the features an Employee may use, and lists them', async () => {
    repo.create.mockResolvedValueOnce({ id: WORKER_ID, name: 'Sita', active: true, permissions: ['work:write', 'harvests:read'] });
    const made = await svc.create('f1', { name: 'Sita', pin: '1234', permissions: ['harvests:read', 'work:write', 'sales:write'] });
    expect(made.permissions).toEqual(['work:write', 'harvests:read']);
    expect(repo.create.mock.calls[0][3]).toEqual(['work:write', 'harvests:read']); // saved clean: field areas only
    repo.findInFarm.mockResolvedValueOnce({ id: WORKER_ID });
    await svc.update('f1', WORKER_ID, { permissions: ['plantings'] }); // old name from an older app
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, expect.objectContaining({ permissions: ['plantings:write', 'trees:write'], bumpTokenVersion: false }));
    repo.list.mockResolvedValueOnce([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, permissions: ['harvests:read', 'sales:write'] },
    ]);
    expect((await svc.list('f1'))[0].permissions).toEqual(['harvests:read']); // never more than field features
  });

  it('reports duplicate names, and passes other errors on', async () => {
    repo.create.mockRejectedValueOnce(unique);
    await expect(svc.create('f1', { name: 'R', pin: '1234' })).rejects.toBeInstanceOf(ConflictException);
    repo.create.mockRejectedValueOnce(new Error('db'));
    await expect(svc.create('f1', { name: 'R', pin: '1234' })).rejects.toThrow('db');
  });

  it('updating: 404 for other farms', async () => {
    repo.findInFarm.mockResolvedValueOnce(null);
    await expect(svc.update('f1', 'x', {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('a new PIN logs the worker out everywhere and clears any lock', async () => {
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID });
    await svc.update('f1', WORKER_ID, { pin: '5678', name: ' New ' });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, expect.objectContaining({
      name: 'New', bumpTokenVersion: true, clearLock: true, pinHash: expect.stringMatching(/^scrypt\$/),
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
      permissions: ['work:write', 'harvests:write'],
    });
    expect(repo.recordLogin).toHaveBeenCalledWith(WORKER_ID);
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
    repo.incrementFailedPin.mockResolvedValueOnce({ failedPinAttempts: 1 });
    await expect(login('0000')).rejects.toThrow(`Wrong PIN — ${MAX_FAILED_PINS - 1} tries left`);
    repo.incrementFailedPin.mockResolvedValueOnce({ failedPinAttempts: MAX_FAILED_PINS - 1 });
    await expect(login('0000')).rejects.toThrow('Wrong PIN — 1 try left');
    expect(repo.lock).not.toHaveBeenCalled();
  });

  it(`locks for ${LOCK_MINUTES} minutes after ${MAX_FAILED_PINS} wrong PINs`, async () => {
    repo.incrementFailedPin.mockResolvedValueOnce({ failedPinAttempts: MAX_FAILED_PINS });
    const err = await login('0000').catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.message).toBe(`Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.`);
    const until: Date = repo.lock.mock.calls[0][1];
    expect(Math.round((until.getTime() - Date.now()) / 60000)).toBe(LOCK_MINUTES);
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
    expect(repo.incrementFailedPin).not.toHaveBeenCalled();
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
  });

  it('writes workers', async () => {
    await repo.create('f1', 'R', 'h', ['harvests']);
    expect(prisma.worker.create).toHaveBeenLastCalledWith({ data: { farmId: 'f1', name: 'R', pinHash: 'h', permissions: ['harvests'] } });
    await repo.create('f1', 'R', 'h');
    expect(prisma.worker.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'R', pinHash: 'h' } });
    await repo.update('w1', { name: 'N', bumpTokenVersion: true, clearLock: true });
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: {
        name: 'N', pinHash: undefined, active: undefined,
        tokenVersion: { increment: 1 }, failedPinAttempts: 0, lockedUntil: null,
      },
    });
    await repo.update('w1', { active: true });
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { name: undefined, pinHash: undefined, active: true, tokenVersion: undefined },
    });
  });

  it('tracks PIN failures, locks and logins', async () => {
    await repo.incrementFailedPin('w1');
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' }, data: { failedPinAttempts: { increment: 1 } },
    });
    const until = new Date();
    await repo.lock('w1', until);
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' }, data: { lockedUntil: until, failedPinAttempts: 0 },
    });
    await repo.recordLogin('w1');
    expect(prisma.worker.update).toHaveBeenLastCalledWith({
      where: { id: 'w1' },
      data: { failedPinAttempts: 0, lockedUntil: null, lastLoginAt: expect.any(Date) },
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

  it('workers:read sees workers and the farm code; workers:write changes them', () => {
    const reflector = new Reflector();
    const roles = (handler: keyof WorkersController) =>
      reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        WorkersController.prototype[handler],
        WorkersController,
      ]);
    expect(roles('list')).toEqual(['workers:read']);
    expect(roles('create')).toEqual(['workers:write']);
    expect(roles('update')).toEqual(['workers:write']);
    expect(roles('getJoinCode')).toEqual(['workers:read']);
    expect(roles('regenerateJoinCode')).toEqual(['workers:write']);
  });

  it('worker-auth endpoints', async () => {
    const ctl = new WorkerAuthController(svc as unknown as WorkersService);
    expect(await ctl.deviceSetup({ joinCode: 'X' })).toBe('device');
    expect(await ctl.login({ joinCode: 'X', workerId: WORKER_ID, pin: '1234' })).toBe('login');
    expect(ctl.me(ctx)).toBe(ctx);
  });
});

describe('worker DTOs', () => {
  it('PINs are 4–6 digits', async () => {
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234' })).errors).toHaveLength(0);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234', permissions: ['harvests:write', 'trees:read'] })).errors).toHaveLength(0);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234', permissions: ['reports:write'] })).properties).toEqual(['permissions']);
    expect((await check(UpdateWorkerDto, { permissions: ['work:read', 'work:read'] })).properties).toEqual(['permissions']);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '123456' })).errors).toHaveLength(0);
    expect((await check(CreateWorkerDto, { name: '', pin: '12a4' })).properties.sort()).toEqual(['name', 'pin']);
    expect((await check(CreateWorkerDto, { name: 'R', pin: '1234567' })).properties).toEqual(['pin']);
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
