import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  LOCK_MINUTES,
  MAX_FAILED_PINS,
  NO_PIN,
  NO_PIN_MESSAGE,
  lockMinutes,
  nameIsEmail,
  WorkersService,
  workerOpenFarms,
} from '../../../src/modules/workers/workers.service';
import { WorkersRepository } from '../../../src/modules/workers/workers.repository';
import { WorkersController } from '../../../src/modules/workers/workers.controller';
import { WorkerAuthController } from '../../../src/modules/workers/worker-auth.controller';
import type { CodeLoginService } from '../../../src/modules/workers/code-login.service';
import {
  CodeLoginDto,
  CreateWorkerDto,
  DeviceSetupDto,
  SendCodeDto,
  InviteWorkerDto,
  LinkGoogleDto,
  RenameSelfDto,
  UpdateWorkerDto,
  WorkerLoginDto,
} from '../../../src/modules/workers/dto/worker.dto';
import { hashJoinCode, hashPin } from '../../../src/common/auth/secrets';
import type { WorkerTokenService } from '../../../src/common/auth/worker-token.service';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const farm = { id: 'f1', name: 'Kovana', slug: 'kovana', timezone: 'Asia/Kolkata' };
const WORKER_ID = '4ae9c286-f850-4c62-9706-1f0c3ab0935c';
const unique = Object.assign(new Error('dup'), { code: 'P2002' });

const CODE_DATE = new Date('2026-12-01T00:00:00Z');

function repoMock() {
  return {
    list: vi.fn(),
    listActive: vi.fn(async () => [{ id: WORKER_ID, name: 'Ramesh' }]),
    findById: vi.fn(),
    findInFarm: vi.fn(),
    findLinkedByEmail: vi.fn(),
    create: vi.fn(async (_f: string, name: string, _hash: string, _digits: number, _permissions?: string[], _email?: string | null, _phone?: string | null) => ({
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
    findActiveFarmBySlug: vi.fn(async () => farm as typeof farm | null),
    hasMemberRole: vi.fn(async () => false),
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
    expect(list.map((w) => w.hasPin)).toEqual([true, true, true]);
  });

  it('a worker added by Gmail has no PIN, and is not flagged as an old short PIN', async () => {
    repo.list.mockResolvedValue([{ id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, pinDigits: NO_PIN }]);
    const [w] = await svc.list('f1');
    expect(w.hasPin).toBe(false);
    expect(w.shortPin).toBe(false);
  });

  it('creates a worker with a hashed PIN (never the PIN itself)', async () => {
    expect(await svc.create('f1', { name: ' Ramesh ', pin: '135790' })).toEqual({
      id: WORKER_ID, name: 'Ramesh', active: true, permissions: ['field:write'], email: null, googleLinked: false, hasPin: true, phone: null,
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

  it('saves a mobile number as +91… / +1…, lists it, and empty clears it', async () => {
    await svc.create('f1', { name: 'R', pin: '135790', phone: '98765 43210' });
    expect(repo.create.mock.calls[0][6]).toBe('+919876543210');
    await svc.create('f1', { name: 'R', pin: '135790' });
    expect(repo.create.mock.calls[1][6]).toBeUndefined();
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID, email: null });
    repo.update.mockResolvedValueOnce({ id: WORKER_ID, name: 'R', active: true, phone: '+15552345678' } as never);
    expect((await svc.update('f1', WORKER_ID, { phone: '+1 (555) 234-5678' })).phone).toBe('+15552345678');
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ phone: '+15552345678', bumpTokenVersion: false }));
    await svc.update('f1', WORKER_ID, { phone: ' ' });
    expect(repo.update).toHaveBeenLastCalledWith(WORKER_ID, expect.objectContaining({ phone: null }));
    repo.list.mockResolvedValue([
      { id: 'a', name: 'A', active: true, lastLoginAt: null, lockedUntil: null, phone: '+919876543210' },
      { id: 'b', name: 'B', active: true, lastLoginAt: null, lockedUntil: null },
    ]);
    expect((await svc.list('f1')).map((w) => w.phone)).toEqual(['+919876543210', null]);
  });

  it('refuses a number we cannot text, and one another worker has', async () => {
    await expect(svc.create('f1', { name: 'R', pin: '135790', phone: '12345' })).rejects.toThrow(/Indian mobile number/);
    expect(repo.create).not.toHaveBeenCalled();
    const dupPhone = Object.assign(new Error('dup'), { code: 'P2002', meta: { target: ['farm_id', 'phone'] } });
    repo.findInFarm.mockResolvedValue({ id: WORKER_ID, email: null });
    repo.update.mockRejectedValueOnce(dupPhone);
    await expect(svc.update('f1', WORKER_ID, { phone: '9876543210' })).rejects.toThrow(/already has this mobile number/);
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

describe('WorkersService — inviting a worker by Gmail (People & roles)', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: WorkersService;
  const row = (over: Record<string, unknown> = {}) => ({
    id: WORKER_ID, name: 'Ramesh', active: true, permissions: null, email: null as string | null, authUserId: null, pinDigits: 6, ...over,
  });
  beforeEach(() => {
    repo = repoMock();
    repo.list.mockResolvedValue([]);
    svc = new WorkersService(repo as unknown as WorkersRepository, {} as WorkerTokenService);
  });

  it('adds a new worker with the Gmail and no PIN (a secret no PIN can match)', async () => {
    repo.create.mockResolvedValueOnce({ ...row({ email: 'sita@gmail.com', pinDigits: NO_PIN }), name: 'Sita' });
    const res = await svc.invite('f1', { email: ' Sita@Gmail.com ', name: ' Sita ' });
    expect(res).toMatchObject({ name: 'Sita', email: 'sita@gmail.com', hasPin: false, added: true });
    const [farmId, name, hash, digits, permissions, email] = repo.create.mock.calls[0];
    expect([farmId, name, digits, permissions, email]).toEqual(['f1', 'Sita', NO_PIN, undefined, 'sita@gmail.com']);
    expect(hash).toMatch(/^scrypt\$/);
    expect(repo.hasMemberRole).toHaveBeenCalledWith('f1', 'sita@gmail.com');
  });

  it('gives the Gmail to the worker with the same name instead of adding a second one', async () => {
    repo.list.mockResolvedValue([row()]);
    repo.update.mockResolvedValueOnce(row({ email: 'r@gmail.com' }) as never);
    const res = await svc.invite('f1', { email: 'r@gmail.com', name: 'ramesh' });
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, { email: 'r@gmail.com', active: true });
    expect(res).toMatchObject({ email: 'r@gmail.com', hasPin: true, added: false });
  });

  it('gives the Gmail to the worker picked by id', async () => {
    repo.list.mockResolvedValue([row()]);
    repo.update.mockResolvedValueOnce(row({ email: 'r@gmail.com' }) as never);
    await svc.invite('f1', { email: 'r@gmail.com', workerId: WORKER_ID });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, { email: 'r@gmail.com', active: true });
  });

  it('a worker id from another farm is not found', async () => {
    await expect(svc.invite('f1', { email: 'r@gmail.com', workerId: WORKER_ID })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('the worker who already has this Gmail is returned as is (asking twice is safe)', async () => {
    repo.list.mockResolvedValue([row({ email: 'r@gmail.com' })]);
    expect(await svc.invite('f1', { email: 'r@gmail.com', name: 'Someone else' })).toMatchObject({ id: WORKER_ID, added: false });
    expect(await svc.invite('f1', { email: 'r@gmail.com', workerId: WORKER_ID })).toMatchObject({ id: WORKER_ID, added: false });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('a turned-off worker with this Gmail is turned back on', async () => {
    repo.list.mockResolvedValue([row({ email: 'r@gmail.com', active: false })]);
    repo.update.mockResolvedValueOnce(row({ email: 'r@gmail.com' }) as never);
    await svc.invite('f1', { email: 'r@gmail.com' });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, { email: undefined, active: true });
  });

  it('refuses a Gmail another worker already uses', async () => {
    repo.list.mockResolvedValue([row(), row({ id: 'w2', name: 'Sita', email: 's@gmail.com' })]);
    await expect(svc.invite('f1', { email: 's@gmail.com', name: 'Ramesh' })).rejects.toThrow('Sita already uses this Gmail');
  });

  it("won't replace a worker's other Gmail from here", async () => {
    repo.list.mockResolvedValue([row({ email: 'old@gmail.com' })]);
    await expect(svc.invite('f1', { email: 'new@gmail.com', name: 'Ramesh' })).rejects.toThrow(/already signs in with old@gmail.com/);
  });

  it('a worker becoming a member: their Gmail, then turned off (logins end)', async () => {
    repo.findInFarm.mockResolvedValueOnce(row({ email: 'r@gmail.com' }));
    expect(await svc.gmailOf('f1', WORKER_ID)).toEqual({ email: 'r@gmail.com', userId: null });
    repo.findInFarm.mockResolvedValueOnce(row({ email: 'r@gmail.com', authUserId: 'u-9' }));
    expect(await svc.gmailOf('f1', WORKER_ID)).toEqual({ email: 'r@gmail.com', userId: 'u-9' });
    repo.findLinkedByEmail.mockResolvedValueOnce({ authUserId: 'u-9' });
    expect(await svc.linkedAccount('f1', 'R@gmail.com')).toBe('u-9');
    repo.findLinkedByEmail.mockResolvedValueOnce(null);
    expect(await svc.linkedAccount('f1', 'r@gmail.com')).toBeNull();
    repo.findInFarm.mockResolvedValueOnce(null);
    await expect(svc.gmailOf('f1', WORKER_ID)).rejects.toBeInstanceOf(NotFoundException);
    repo.findInFarm.mockResolvedValueOnce(row());
    await expect(svc.gmailOf('f1', WORKER_ID)).rejects.toThrow(/Add a Gmail/);
    repo.findInFarm.mockResolvedValueOnce(row({ email: 'r@gmail.com' }));
    repo.update.mockResolvedValueOnce(row({ email: 'r@gmail.com', active: false }) as never);
    expect(await svc.retire('f1', WORKER_ID)).toMatchObject({ active: false });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, expect.objectContaining({ active: false, bumpTokenVersion: true }));
  });

  it('refuses a Gmail that has a member role here (it would open the owner app instead)', async () => {
    repo.hasMemberRole.mockResolvedValueOnce(true);
    await expect(svc.invite('f1', { email: 'm@gmail.com', name: 'M' })).rejects.toThrow(/already has a role on People/);
  });

  it('a new worker needs a name', async () => {
    await expect(svc.invite('f1', { email: 'x@gmail.com' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.invite('f1', { email: 'x@gmail.com', name: '  ' })).rejects.toThrow("Enter the worker's name");
  });

  it('a clash saving the new worker is a clear conflict', async () => {
    repo.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002', meta: { target: ['farm_id', 'email'] } }));
    await expect(svc.invite('f1', { email: 'x@gmail.com', name: 'X' })).rejects.toBeInstanceOf(ConflictException);
    repo.create.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.invite('f1', { email: 'x@gmail.com', name: 'X' })).rejects.toThrow('db down');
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
    expect(await svc.deviceSetup({ joinCode: 'abcd efgh' })).toEqual({
      farm, workers: [{ id: WORKER_ID, name: 'Ramesh', phoneEnd: null, sms: false }],
    });
    expect(repo.findFarmByJoinCode).toHaveBeenCalledWith(hashJoinCode('ABCDEFGH'));
  });

  it('device setup shows only the last digits of a worker\'s number', async () => {
    repo.listActive.mockResolvedValueOnce([{ id: WORKER_ID, name: 'Ramesh', phone: '+919876543210' }] as never);
    expect((await svc.deviceSetup({ joinCode: 'abcd efgh' })).workers).toEqual([
      { id: WORKER_ID, name: 'Ramesh', phoneEnd: '••••3210', sms: true },
    ]);
  });

  it('unknown farm codes are rejected', async () => {
    repo.findFarmByJoinCode.mockResolvedValueOnce(null as never);
    await expect(svc.deviceSetup({ joinCode: 'nope' })).rejects.toThrow('Unknown farm code');
  });

  it('an open farm (kovana by default) is reached by its slug, without a code and without phone digits', async () => {
    repo.listActive.mockResolvedValueOnce([{ id: WORKER_ID, name: 'Ramesh', phone: '+919876543210' }] as never);
    expect(await svc.deviceSetup({ farm: ' Kovana ' })).toEqual({
      farm, workers: [{ id: WORKER_ID, name: 'Ramesh', phoneEnd: null, sms: true }],
    });
    expect(repo.findActiveFarmBySlug).toHaveBeenCalledWith('kovana');
    expect(repo.findFarmByJoinCode).not.toHaveBeenCalled();
  });

  it('a farm code wins over a slug', async () => {
    expect((await svc.farmFor({ joinCode: 'abcd efgh', farm: 'kovana' })).open).toBe(false);
    expect(repo.findActiveFarmBySlug).not.toHaveBeenCalled();
  });

  it('a slug that is not open, a missing farm or no key at all is 401 UNKNOWN_FARM_CODE', async () => {
    await expect(svc.deviceSetup({ farm: 'demo' })).rejects.toThrow('Unknown farm code');
    await expect(svc.deviceSetup({})).rejects.toThrow('Unknown farm code');
    expect(repo.findActiveFarmBySlug).not.toHaveBeenCalled();
    repo.findActiveFarmBySlug.mockResolvedValueOnce(null);
    await expect(svc.deviceSetup({ farm: 'kovana' })).rejects.toThrow('Unknown farm code');
  });

  it('PIN login works on an open farm without a code', async () => {
    expect(await svc.login({ farm: 'kovana', workerId: WORKER_ID, pin: '1234' })).toMatchObject({ token: 'jwt' });
    expect(repo.findFarmByJoinCode).not.toHaveBeenCalled();
  });

  it('the right PIN logs in and resets failures', async () => {
    expect(await login()).toEqual({
      token: 'jwt', expiresAt: new Date(0), worker: { id: WORKER_ID, name: 'Ramesh' }, farm,
      permissions: ['field:write'],
    });
    expect(repo.recordLogin).toHaveBeenCalledWith(WORKER_ID, 4); // remembers the PIN's length (an old 4-digit one here)
  });

  it('a worker added by Gmail with no PIN yet is told to use Google, and no try is counted', async () => {
    repo.findById.mockResolvedValueOnce({ id: WORKER_ID, active: true, pinHash, pinDigits: NO_PIN, lockedUntil: null, farmId: 'f1' });
    await expect(login()).rejects.toThrow(NO_PIN_MESSAGE);
    expect(repo.reservePinTry).not.toHaveBeenCalled();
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

  it('Link Google refuses an Owner\'s "View as" preview login', async () => {
    tokens.verify.mockResolvedValueOnce({ workerId: WORKER_ID, farmId: 'f1', version: 2, preview: true });
    await expect(svc.linkGoogle({ id: 'u1' }, 'worker-jwt')).rejects.toMatchObject({
      response: { code: 'PREVIEW_ONLY' },
    });
    expect(repo.findById).not.toHaveBeenCalled();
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

describe('worker names from Google, and workers renaming themselves', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: WorkersService;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byGmail: any = {
    id: WORKER_ID, name: 'drym', active: true, farmId: 'f1', tokenVersion: 0, permissions: null,
    email: 'drym@gmail.com', authUserId: 'u1', farm,
  };
  const workerCtx = { farmId: 'f1', principal: { kind: 'worker', workerId: WORKER_ID, name: 'drym' } } as unknown as FarmContext;

  beforeEach(() => {
    repo = repoMock();
    const tokens = { sign: vi.fn(async () => ({ token: 'jwt', expiresAt: new Date(0) })), verify: vi.fn(async () => ({ workerId: WORKER_ID, farmId: 'f1', version: 0 })) };
    svc = new WorkersService(repo as unknown as WorkersRepository, tokens as unknown as WorkerTokenService);
  });

  it('nameIsEmail: the address or the part before @ only', () => {
    expect(nameIsEmail('drym', 'Drym@gmail.com')).toBe(true);
    expect(nameIsEmail(' DRYM@gmail.com ', 'drym@gmail.com')).toBe(true);
    expect(nameIsEmail('Yogendra', 'drym@gmail.com')).toBe(false);
    expect(nameIsEmail('a@b.c', null)).toBe(true);
    expect(nameIsEmail('Ramesh', undefined)).toBe(false);
  });

  it('a worker still called by their Gmail gets the Google name at sign-in', async () => {
    repo.findForGoogle.mockResolvedValue([byGmail]);
    repo.linkGoogle.mockResolvedValue({ ...byGmail, authUserId: 'u1' });
    repo.update.mockResolvedValue({ ...byGmail, name: 'Yogendra Mani' });
    const res = await svc.googleLogin({ id: 'u1', email: 'drym@gmail.com', name: 'Yogendra Mani' });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, { name: 'Yogendra Mani' });
    expect(res.worker).toEqual({ id: WORKER_ID, name: 'Yogendra Mani' });
  });

  it('a typed name, a Google account with no name, or a name taken is left alone', async () => {
    repo.findForGoogle.mockResolvedValue([{ ...byGmail, name: 'Yogi' }]);
    repo.linkGoogle.mockResolvedValue({ ...byGmail, name: 'Yogi' });
    expect((await svc.googleLogin({ id: 'u1', email: 'drym@gmail.com', name: 'Yogendra Mani' })).worker.name).toBe('Yogi');
    repo.linkGoogle.mockResolvedValue(byGmail);
    expect((await svc.googleLogin({ id: 'u1', email: 'drym@gmail.com' })).worker.name).toBe('drym');
    expect(repo.update).not.toHaveBeenCalled();
    repo.update.mockRejectedValueOnce(unique);
    expect((await svc.googleLogin({ id: 'u1', email: 'drym@gmail.com', name: 'Ramesh' })).worker.name).toBe('drym');
    repo.update.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.googleLogin({ id: 'u1', email: 'drym@gmail.com', name: 'Ramesh' })).rejects.toThrow('db down');
  });

  it('Link Google also fills in the name (the Gmail it links counts)', async () => {
    repo.findById.mockResolvedValue({ ...byGmail, email: null });
    repo.linkGoogle.mockResolvedValue({ ...byGmail, email: null, authUserId: 'u1' });
    repo.update.mockResolvedValue({ ...byGmail, name: 'Yogendra Mani' });
    const res = await svc.linkGoogle({ id: 'u1', email: 'drym@gmail.com', name: 'Yogendra Mani' }, 'worker-jwt');
    expect(res.name).toBe('Yogendra Mani');
  });

  it('a worker renames themselves; a name taken is 409; members are refused', async () => {
    repo.update.mockResolvedValue({ ...byGmail, name: 'Yogendra' });
    expect(await svc.renameSelf(workerCtx, ' Yogendra ')).toEqual({ id: WORKER_ID, name: 'Yogendra' });
    expect(repo.update).toHaveBeenCalledWith(WORKER_ID, { name: 'Yogendra' });
    repo.update.mockRejectedValueOnce(unique);
    await expect(svc.renameSelf(workerCtx, 'Ramesh')).rejects.toBeInstanceOf(ConflictException);
    repo.update.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.renameSelf(workerCtx, 'X')).rejects.toThrow('db down');
    const member = { ...workerCtx, principal: { kind: 'member', userId: 'u1' } } as FarmContext;
    await expect(svc.renameSelf(member, 'X')).rejects.toThrow(/Only a worker/);
  });

  it('RenameSelfDto needs a name of at most 60 characters', async () => {
    expect((await check(RenameSelfDto, { name: 'Yogendra' })).errors).toHaveLength(0);
    expect((await check(RenameSelfDto, { name: '' })).properties).toEqual(['name']);
    expect((await check(RenameSelfDto, { name: 'x'.repeat(61) })).properties).toEqual(['name']);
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
      farm: { id: 'f1', name: 'Kovana', slug: 'kovana', timezone: 'Asia/Kolkata' }, permissions: ['field:read'],
    });
    expect(repo.findWithFarm).toHaveBeenCalledWith(WORKER_ID);
    expect(tokens.sign).toHaveBeenCalledWith(worker, {});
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

describe('WorkersService — Owner previews the app as a worker ("View as")', () => {
  const worker = { id: WORKER_ID, name: 'Ramesh', active: true, farmId: 'f1', tokenVersion: 2, permissions: null, farm: { ...farm, isActive: true } };
  const owner = { farmId: 'f1', role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } } as unknown as FarmContext;
  let repo: ReturnType<typeof repoMock>;
  let tokens: { sign: ReturnType<typeof vi.fn> };
  let svc: WorkersService;

  beforeEach(() => {
    repo = repoMock();
    tokens = { sign: vi.fn(async () => ({ token: 'peek', expiresAt: new Date(2) })) };
    svc = new WorkersService(repo as unknown as WorkersRepository, tokens as unknown as WorkerTokenService);
  });

  it('gives a read-only preview login for one of the farm\'s workers, changing nothing', async () => {
    repo.findWithFarm.mockResolvedValue(worker);
    expect(await svc.preview(owner, WORKER_ID)).toEqual({
      token: 'peek', expiresAt: new Date(2), worker: { id: WORKER_ID, name: 'Ramesh' },
      farm: { id: 'f1', name: 'Kovana', slug: 'kovana', timezone: 'Asia/Kolkata' }, permissions: ['field:write'], preview: true,
    });
    expect(tokens.sign).toHaveBeenCalledWith(worker, { preview: true });
    // No login counted, no PIN try, nothing written.
    expect(repo.recordLogin).not.toHaveBeenCalled();
    expect(repo.reservePinTry).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('refuses a missing, turned-off or other farm\'s worker', async () => {
    for (const w of [null, { ...worker, active: false }, { ...worker, farmId: 'f2' }]) {
      repo.findWithFarm.mockResolvedValueOnce(w);
      await expect(svc.preview(owner, WORKER_ID)).rejects.toBeInstanceOf(NotFoundException);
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
      where: { farmId: 'f1', active: true }, select: { id: true, name: true, phone: true },
    }));
    await repo.findInFarm('f1', 'w1');
    expect(prisma.worker.findFirst).toHaveBeenCalledWith({ where: { id: 'w1', farmId: 'f1' } });
    await repo.findLinkedByEmail('f1', 'R@gmail.com');
    expect(prisma.worker.findFirst).toHaveBeenLastCalledWith({
      where: { farmId: 'f1', email: { equals: 'R@gmail.com', mode: 'insensitive' }, authUserId: { not: null } },
      select: { authUserId: true },
    });
    await repo.findById('w1');
    expect(prisma.worker.findUnique).toHaveBeenCalledWith({ where: { id: 'w1' } });
    await repo.findWithFarm('w1');
    expect(prisma.worker.findUnique).toHaveBeenLastCalledWith({ where: { id: 'w1' }, include: { farm: true } });
  });

  it('finds whether an email has a member role on the farm (invite or membership)', async () => {
    expect(await repo.hasMemberRole('f1', 'm@gmail.com')).toBe(false);
    const match = { equals: 'm@gmail.com', mode: 'insensitive' };
    expect(prisma.userInvite.findFirst).toHaveBeenCalledWith({ where: { farmId: 'f1', email: match }, select: { id: true } });
    expect(prisma.farmMembership.findFirst).toHaveBeenCalledWith({
      where: { farmId: 'f1', user: { email: match } },
      select: { id: true },
    });
    prisma.farmMembership.findFirst.mockResolvedValueOnce({ id: 1n });
    expect(await repo.hasMemberRole('f1', 'm@gmail.com')).toBe(true);
    prisma.userInvite.findFirst.mockResolvedValueOnce({ id: 2n });
    expect(await repo.hasMemberRole('f1', 'm@gmail.com')).toBe(true);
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
    await repo.recordCodeLogin('w1');
    expect(prisma.worker.update).toHaveBeenLastCalledWith({ where: { id: 'w1' }, data: { lastLoginAt: expect.any(Date) } });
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

  it('finds an active farm by its slug', async () => {
    prisma.farm.findFirst.mockResolvedValueOnce(farm);
    expect(await repo.findActiveFarmBySlug('kovana')).toBe(farm);
    expect(prisma.farm.findFirst).toHaveBeenCalledWith({ where: { slug: 'kovana', isActive: true } });
  });
});

describe('workerOpenFarms', () => {
  it('defaults to kovana, reads a list, and "-" means none', () => {
    expect(workerOpenFarms({})).toEqual(['kovana']);
    expect(workerOpenFarms({ WORKER_OPEN_FARMS: ' ' })).toEqual(['kovana']);
    expect(workerOpenFarms({ WORKER_OPEN_FARMS: 'kovana, other ,' })).toEqual(['kovana', 'other']);
    expect(workerOpenFarms({ WORKER_OPEN_FARMS: '-' })).toEqual([]);
  });
});

describe('worker controllers', () => {
  const ctx = { farmId: 'f1', role: 'admin' } as FarmContext;
  const svc = {
    list: vi.fn(async () => 'list'),
    create: vi.fn(async () => 'created'),
    update: vi.fn(async () => 'updated'),
    invite: vi.fn(async () => 'invited'),
    regenerateJoinCode: vi.fn(async () => 'code'),
    getJoinCode: vi.fn(async () => 'current'),
    deviceSetup: vi.fn(async () => 'device'),
    login: vi.fn(async () => 'login'),
    googleLogin: vi.fn(async () => 'google'),
    linkGoogle: vi.fn(async () => 'linked'),
    renew: vi.fn(async () => 'renewed'),
    renameSelf: vi.fn(async () => 'renamed'),
    preview: vi.fn(async () => 'preview'),
  };

  it('owner endpoints use the guarded farm', async () => {
    const ctl = new WorkersController(svc as unknown as WorkersService);
    expect(await ctl.list(ctx)).toBe('list');
    expect(await ctl.create(ctx, { name: 'R', pin: '1234' })).toBe('created');
    expect(await ctl.update(ctx, WORKER_ID, { active: false })).toBe('updated');
    expect(await ctl.invite(ctx, { email: 'r@gmail.com', name: 'R' })).toBe('invited');
    expect(svc.invite).toHaveBeenCalledWith('f1', { email: 'r@gmail.com', name: 'R' });
    expect(await ctl.regenerateJoinCode(ctx)).toBe('code');
    expect(await ctl.getJoinCode(ctx)).toBe('current');
    expect(svc.update).toHaveBeenCalledWith('f1', WORKER_ID, { active: false });
    expect(await ctl.preview(ctx, WORKER_ID)).toBe('preview');
    expect(svc.preview).toHaveBeenCalledWith(ctx, WORKER_ID);
  });

  it('team:read sees workers, team:write or field:write the farm code; team:write changes them', () => {
    const reflector = new Reflector();
    const roles = (handler: keyof WorkersController) =>
      reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        WorkersController.prototype[handler],
        WorkersController,
      ]);
    expect(roles('list')).toEqual(['team:read']);
    expect(roles('create')).toEqual(['team:write']);
    expect(roles('update')).toEqual(['team:write']);
    expect(roles('invite')).toEqual(['team:write']);
    expect(roles('getJoinCode')).toEqual(['team:write', 'field:write']); // not a Viewer
    expect(roles('regenerateJoinCode')).toEqual(['team:write']);
    // "View as Worker" is the Owner's alone, and only with Google.
    expect(roles('preview')).toEqual(['setup:write']);
    expect(reflector.get(MEMBERS_ONLY_KEY, WorkersController.prototype.preview)).toBe(true);
  });

  it('worker-auth endpoints', async () => {
    const codes = { send: vi.fn(async () => 'sent'), login: vi.fn(async () => 'code-login') };
    const ctl = new WorkerAuthController(svc as unknown as WorkersService, codes as unknown as CodeLoginService);
    expect(await ctl.sendCode({ joinCode: 'X', workerId: WORKER_ID })).toBe('sent');
    expect(await ctl.codeLogin({ joinCode: 'X', workerId: WORKER_ID, idToken: 'a.b.c' })).toBe('code-login');
    expect(codes.login).toHaveBeenCalledWith({ joinCode: 'X', workerId: WORKER_ID, idToken: 'a.b.c' });
    expect(await ctl.deviceSetup({ joinCode: 'X' })).toBe('device');
    expect(svc.deviceSetup).toHaveBeenCalledWith({ joinCode: 'X' });
    expect(await ctl.login({ joinCode: 'X', workerId: WORKER_ID, pin: '1234' })).toBe('login');
    expect(ctl.me(ctx)).toBe(ctx);
    const user = { id: 'u1', email: 'r@gmail.com' };
    expect(await ctl.google(user)).toBe('google');
    expect(await ctl.linkGoogle(user, { workerToken: 'jwt' })).toBe('linked');
    expect(svc.linkGoogle).toHaveBeenCalledWith(user, 'jwt');
    expect(await ctl.renew(ctx)).toBe('renewed');
    expect(svc.renew).toHaveBeenCalledWith(ctx);
    expect(await ctl.renameSelf(ctx, { name: 'Yogi' })).toBe('renamed');
    expect(svc.renameSelf).toHaveBeenCalledWith(ctx, 'Yogi');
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

  it('inviting a worker needs a real Gmail; name and worker id are optional', async () => {
    expect((await check(InviteWorkerDto, { email: 'r@gmail.com' })).errors).toHaveLength(0);
    expect((await check(InviteWorkerDto, { email: 'r@gmail.com', name: 'R', workerId: WORKER_ID })).errors).toHaveLength(0);
    const bad = await check(InviteWorkerDto, { email: 'nope', name: 'x'.repeat(61), workerId: 'w1' });
    expect(bad.properties.sort()).toEqual(['email', 'name', 'workerId']);
  });

  it("sign-in codes: a worker id, and Firebase's token; a phone is optional text", async () => {
    expect((await check(SendCodeDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID })).errors).toHaveLength(0);
    expect((await check(SendCodeDto, { joinCode: 'ABCD-EFGH', workerId: 'x' })).properties).toEqual(['workerId']);
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln';
    expect((await check(CodeLoginDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID, idToken: jwt })).errors).toHaveLength(0);
    expect((await check(CodeLoginDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID, idToken: '123456' })).properties).toEqual(['idToken']);
    expect((await check(UpdateWorkerDto, { phone: '98765 43210' })).errors).toHaveLength(0);
    expect((await check(UpdateWorkerDto, { phone: '9'.repeat(30) })).properties).toEqual(['phone']);
  });

  it('updates are all optional', async () => {
    expect((await check(UpdateWorkerDto, {})).errors).toHaveLength(0);
    expect((await check(UpdateWorkerDto, { active: 'yes' })).properties).toEqual(['active']);
  });

  it('login needs a code, a worker id and a PIN', async () => {
    expect((await check(DeviceSetupDto, { joinCode: 'ABCD-EFGH' })).errors).toHaveLength(0);
    expect((await check(DeviceSetupDto, { farm: 'kovana' })).errors).toHaveLength(0);
    const ok = await check(WorkerLoginDto, { joinCode: 'ABCD-EFGH', workerId: WORKER_ID, pin: '1234' });
    expect(ok.errors).toHaveLength(0);
    const bad = await check(WorkerLoginDto, { joinCode: '', workerId: 'x', pin: '' });
    expect(bad.properties.sort()).toEqual(['joinCode', 'pin', 'workerId']);
  });
});
