import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AuthService } from '../../../src/modules/auth/auth.service';
import { AuthRepository } from '../../../src/modules/auth/auth.repository';
import { AuthController } from '../../../src/modules/auth/auth.controller';
import { LoginEventDto } from '../../../src/modules/auth/dto/login-event.dto';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const user = { id: 'u1', email: 'a@b.c' };

function repoMock() {
  return {
    upsertProfile: vi.fn(),
    recordLogin: vi.fn(),
    getProfile: vi.fn(async () => ({ id: 'u1' })),
    recentLogins: vi.fn(async () => [{ id: 1n }]),
    findInviteByEmail: vi.fn(),
    countMemberships: vi.fn(async () => 0),
    firstFarm: vi.fn(async () => ({ id: 'f1' }) as { id: string } | null),
    createMembership: vi.fn(),
    deleteInvite: vi.fn(),
  };
}

describe('AuthService', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: AuthService;
  beforeEach(() => {
    repo = repoMock();
    svc = new AuthService(repo as unknown as AuthRepository);
  });

  it('records a login for an existing member with no invite', async () => {
    repo.countMemberships.mockResolvedValue(1);
    await svc.recordLogin(user, 'UA');
    expect(repo.upsertProfile).toHaveBeenCalledWith('u1', 'a@b.c', undefined);
    await svc.recordLogin({ ...user, name: 'Asha Rao' }, 'UA');
    expect(repo.upsertProfile).toHaveBeenLastCalledWith('u1', 'a@b.c', 'Asha Rao');
    expect(repo.createMembership).not.toHaveBeenCalled();
    expect(repo.recordLogin).toHaveBeenCalledWith('u1', 'a@b.c', 'UA');
  });

  it('turns a per-farm invite into a membership of that farm only, with its permissions', async () => {
    repo.findInviteByEmail.mockResolvedValue({ id: 5n, role: 'manager', farmId: 'f2', permissions: ['work'] });
    await svc.recordLogin(user);
    expect(repo.createMembership).toHaveBeenCalledTimes(1);
    expect(repo.createMembership).toHaveBeenCalledWith('u1', 'f2', 'manager', ['work']);
    // The used invite goes, so another farm can invite this person later.
    expect(repo.deleteInvite).toHaveBeenCalledWith(5n);
    // Already a member elsewhere: a new farm's invite still joins that farm.
    repo.countMemberships.mockResolvedValue(1);
    await svc.recordLogin(user);
    expect(repo.createMembership).toHaveBeenCalledTimes(2);
  });

  it('old invites with no farm join the first farm only (never other farms), on first login only', async () => {
    repo.findInviteByEmail.mockResolvedValue({ role: 'supervisor', farmId: null });
    await svc.recordLogin(user);
    expect(repo.createMembership).toHaveBeenCalledTimes(1);
    expect(repo.createMembership).toHaveBeenCalledWith('u1', 'f1', 'supervisor');
    expect(repo.deleteInvite).not.toHaveBeenCalled(); // old invites stay (documented)
    repo.createMembership.mockClear();
    repo.firstFarm.mockResolvedValueOnce(null); // no active farm at all
    await svc.recordLogin(user);
    expect(repo.createMembership).not.toHaveBeenCalled();
    repo.createMembership.mockClear();
    repo.countMemberships.mockResolvedValue(1);
    await svc.recordLogin(user);
    expect(repo.createMembership).not.toHaveBeenCalled();
  });

  it('rejects people who are not invited (or have no email)', async () => {
    await expect(svc.recordLogin(user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.recordLogin({ id: 'u2' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.findInviteByEmail).toHaveBeenCalledTimes(1);
  });

  it('returns profile and recent logins', async () => {
    expect(await svc.getMe(user)).toEqual({ profile: { id: 'u1' }, recentLogins: [{ id: 1n }] });
  });
});

describe('AuthRepository', () => {
  let prisma: PrismaMock;
  let repo: AuthRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new AuthRepository(prisma as unknown as PrismaService);
  });

  it('upserts profiles and reads them back', async () => {
    await repo.upsertProfile('u1', 'a@b.c');
    expect(prisma.profile.upsert).toHaveBeenCalledWith({
      where: { id: 'u1' },
      update: { email: 'a@b.c' },
      create: { id: 'u1', email: 'a@b.c', fullName: undefined },
    });
    // The Google name is written when known, never cleared when missing.
    await repo.upsertProfile('u1', 'a@b.c', 'Asha Rao');
    expect(prisma.profile.upsert).toHaveBeenLastCalledWith({
      where: { id: 'u1' },
      update: { email: 'a@b.c', fullName: 'Asha Rao' },
      create: { id: 'u1', email: 'a@b.c', fullName: 'Asha Rao' },
    });
    await repo.getProfile('u1');
    expect(prisma.profile.findUnique).toHaveBeenCalledWith({ where: { id: 'u1' } });
  });

  it('records a login atomically', async () => {
    await repo.recordLogin('u1', 'a@b.c', 'UA');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.profile.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' } }),
    );
    expect(prisma.loginEvent.create).toHaveBeenCalledWith({
      data: { userId: 'u1', email: 'a@b.c', userAgent: 'UA' },
    });
  });

  it('lists recent logins (default 10)', async () => {
    await repo.recentLogins('u1');
    expect(prisma.loginEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10 }));
    await repo.recentLogins('u1', 3);
    expect(prisma.loginEvent.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 3 }));
  });

  it('handles invites and memberships', async () => {
    await repo.findInviteByEmail('A@B.C');
    expect(prisma.userInvite.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: 'A@B.C', mode: 'insensitive' } },
    });
    await repo.deleteInvite(5n);
    expect(prisma.userInvite.deleteMany).toHaveBeenCalledWith({ where: { id: 5n } });
    await repo.countMemberships('u1');
    expect(prisma.farmMembership.count).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    await repo.firstFarm();
    expect(prisma.farm.findFirst).toHaveBeenCalledWith({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
    await repo.createMembership('u1', 'f1', 'admin');
    expect(prisma.farmMembership.upsert).toHaveBeenCalledWith({
      where: { userId_farmId: { userId: 'u1', farmId: 'f1' } },
      update: {},
      create: { userId: 'u1', farmId: 'f1', role: 'admin', permissions: undefined },
    });
    await repo.createMembership('u1', 'f1', 'manager', ['reports']);
    expect(prisma.farmMembership.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ create: { userId: 'u1', farmId: 'f1', role: 'manager', permissions: ['reports'] } }),
    );
  });
});

describe('AuthController', () => {
  it('delegates to the service', async () => {
    const svc = { recordLogin: vi.fn(), getMe: vi.fn(async () => 'me') };
    const ctl = new AuthController(svc as unknown as AuthService);
    await ctl.loginEvent(user, { userAgent: 'UA' });
    expect(svc.recordLogin).toHaveBeenCalledWith(user, 'UA');
    expect(await ctl.me(user)).toBe('me');
  });

  it('validates the login-event body', async () => {
    expect((await check(LoginEventDto, {})).errors).toHaveLength(0);
    expect((await check(LoginEventDto, { userAgent: 'x'.repeat(600) })).properties).toEqual(['userAgent']);
  });
});
