import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../../src/common/auth/principal';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import { PeopleService } from '../../../src/modules/people/people.service';
import { PeopleRepository } from '../../../src/modules/people/people.repository';
import { PeopleController } from '../../../src/modules/people/people.controller';
import { InviteDto, SetAccessDto } from '../../../src/modules/people/dto/people.dto';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const admin: FarmContext = {
  farmId: 'f1',
  role: 'owner',
  permissions: ['team:read', 'team:write'],
  principal: { kind: 'member', userId: 'u1', email: 'o@x.y' },
};
const asWorker: FarmContext = {
  farmId: 'f1',
  role: 'worker',
  permissions: ['field:read', 'field:write'],
  principal: { kind: 'worker', workerId: 'w1', name: 'R' },
};

function repoMock() {
  return {
    listMembers: vi.fn(async () => [
      { id: 1n, userId: 'u1', role: 'admin', permissions: null, user: { email: 'O@x.y', fullName: 'Gagan', lastLoginAt: null } },
      { id: 2n, userId: 'u2', role: 'supervisor', permissions: ['work'], user: { email: null, fullName: null, lastLoginAt: null } },
    ]),
    listInvites: vi.fn(async () => [
      { id: 7n, email: 'o@x.y', role: 'admin', permissions: null },
      { id: 8n, email: 'new@x.y', role: 'manager', permissions: ['reports:read'] },
    ]),
    findMember: vi.fn(async (_f: string, id: bigint) => ({ id, userId: id === 1n ? 'u1' : 'u2', user: { email: 'P@x.y' } as { email: string | null } | null })),
    updateMember: vi.fn(async () => 'updated'),
    deleteMember: vi.fn(),
    findInviteByEmail: vi.fn(async () => null as unknown),
    findInvite: vi.fn(async (_f: string, id: bigint) => ({ id })),
    upsertInvite: vi.fn(async () => 'invite'),
    updateInvite: vi.fn(async () => 'invite-updated'),
    deleteInvite: vi.fn(),
  };
}

describe('PeopleService', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: PeopleService;
  beforeEach(() => {
    repo = repoMock();
    svc = new PeopleService(repo as unknown as PeopleRepository);
  });

  it('lists members with their permissions, unused invites, and the presets', async () => {
    const out = await svc.list(admin);
    expect(out.members).toEqual([
      expect.objectContaining({ id: 1n, role: 'owner', permissions: ['field:write', 'sales:write', 'team:write'], usesPreset: true, isYou: true, name: 'Gagan' }),
      expect.objectContaining({ id: 2n, role: 'manager', permissions: ['field:write'], usesPreset: false, isYou: false }),
    ]);
    // The invite for someone who already joined is left out.
    expect(out.invites).toEqual([
      { id: 8n, email: 'new@x.y', role: 'manager', permissions: ['sales:read'], usesPreset: false },
    ]);
    expect(out.allPermissions).toContain('team:write');
    expect(out.areas).toEqual(['field', 'sales', 'team']);
    expect(out.presets.manager).toEqual(['field:write', 'sales:write', 'team:read']);
    expect(out.presets.viewer).toEqual(['field:read', 'sales:read', 'team:read']);
    expect((await svc.list(asWorker)).members.every((m) => !m.isYou)).toBe(true);
  });

  it('invites an email to this farm, with ticks or the preset', async () => {
    await svc.invite(admin, { email: ' New@X.y ', role: 'manager' });
    expect(repo.upsertInvite).toHaveBeenCalledWith('f1', 'new@x.y', 'manager', Prisma.DbNull);
    repo.findInviteByEmail.mockResolvedValueOnce({ email: 'New@X.y', farmId: 'f1' });
    // An older app still sends 'admin' and nine-area names: saved as Owner and the three areas.
    await svc.invite(admin, { email: 'new@x.y', role: 'admin', permissions: ['setup:write', 'work:read', 'harvests:write'] });
    expect(repo.upsertInvite).toHaveBeenLastCalledWith('f1', 'New@X.y', 'owner', ['field:write', 'team:write']);
    await svc.invite(admin, { email: 'v@x.y', role: 'viewer' });
    expect(repo.upsertInvite).toHaveBeenLastCalledWith('f1', 'v@x.y', 'viewer', Prisma.DbNull);
  });

  it("won't take over an invite for another farm", async () => {
    repo.findInviteByEmail.mockResolvedValueOnce({ email: 'a@b.c', farmId: 'f2' });
    await expect(svc.invite(admin, { email: 'a@b.c', role: 'manager' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('changes and removes invites of this farm only', async () => {
    expect(await svc.updateInvite(admin, '8', { role: 'owner' })).toBe('invite-updated');
    expect(repo.findInvite).toHaveBeenCalledWith('f1', 8n);
    expect(repo.updateInvite).toHaveBeenCalledWith(8n, 'owner', Prisma.DbNull);
    await svc.removeInvite(admin, '8');
    expect(repo.deleteInvite).toHaveBeenCalledWith(8n);
    repo.findInvite.mockResolvedValue(null as never);
    await expect(svc.updateInvite(admin, '9', { role: 'admin' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.removeInvite(admin, '9')).rejects.toBeInstanceOf(NotFoundException);
  });

  it("changes another person's role and ticks, or removes them", async () => {
    expect(await svc.updateMember(admin, '2', { role: 'manager', permissions: ['sales:read'] })).toBe('updated');
    expect(repo.updateMember).toHaveBeenCalledWith(2n, 'manager', ['sales:read']);
    await svc.removeMember(admin, '2');
    expect(repo.deleteMember).toHaveBeenCalledWith(2n, admin.farmId, 'P@x.y');
    repo.findMember.mockResolvedValueOnce({ id: 4n, userId: 'u4', user: null });
    await svc.removeMember(admin, '4'); // no profile email: nothing to match an invite by
    expect(repo.deleteMember).toHaveBeenCalledWith(4n, admin.farmId, null);
    repo.findMember.mockResolvedValue(null as never);
    await expect(svc.updateMember(admin, '3', { role: 'admin' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets you change your own access, but not drop team:write or remove yourself', async () => {
    await svc.updateMember(admin, '1', { role: 'owner', permissions: ['team:write', 'field:read'] });
    expect(repo.updateMember).toHaveBeenCalledWith(1n, 'owner', ['field:read', 'team:write']);
    await svc.updateMember(admin, '1', { role: 'owner' }); // the Owner preset keeps team:write
    await svc.updateMember(admin, '1', { role: 'owner', permissions: ['people.manage'] }); // old name
    await expect(svc.updateMember(admin, '1', { role: 'manager' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.updateMember(admin, '1', { role: 'viewer' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      svc.updateMember(admin, '1', { role: 'owner', permissions: ['team:read', 'field:write'] }),
    ).rejects.toThrow('change the team');
    await expect(svc.removeMember(admin, '1')).rejects.toThrow("can't remove yourself");
  });
});

describe('PeopleRepository', () => {
  let prisma: PrismaMock;
  let repo: PeopleRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new PeopleRepository(prisma as unknown as PrismaService);
  });

  it('reads and writes members of one farm', async () => {
    await repo.listMembers('f1');
    expect(prisma.farmMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1' } }));
    await repo.findMember('f1', 2n);
    expect(prisma.farmMembership.findFirst).toHaveBeenCalledWith({
      where: { farmId: 'f1', id: 2n },
      include: { user: { select: { email: true } } },
    });
    await repo.updateMember(2n, 'admin', ['work']);
    expect(prisma.farmMembership.update).toHaveBeenCalledWith({
      where: { id: 2n },
      data: { role: 'admin', permissions: ['work'] },
    });
    prisma.userInvite.deleteMany.mockReturnValue('drop-invites');
    prisma.farmMembership.delete.mockReturnValue('drop-member');
    await repo.deleteMember(2n, 'f1', 'P@x.y');
    // The invite goes with the membership, or the next sign-in would re-add them.
    expect(prisma.userInvite.deleteMany).toHaveBeenCalledWith({
      where: { email: { equals: 'P@x.y', mode: 'insensitive' }, OR: [{ farmId: 'f1' }, { farmId: null }] },
    });
    expect(prisma.farmMembership.delete).toHaveBeenCalledWith({ where: { id: 2n } });
    expect(prisma.$transaction).toHaveBeenLastCalledWith(['drop-invites', 'drop-member']);
    await repo.deleteMember(3n, 'f1', null);
    expect(prisma.$transaction).toHaveBeenLastCalledWith(['drop-member']);
  });

  it('reads and writes invites', async () => {
    await repo.listInvites('f1');
    expect(prisma.userInvite.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1' } }));
    await repo.findInviteByEmail('A@b.c');
    expect(prisma.userInvite.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: 'A@b.c', mode: 'insensitive' } },
    });
    await repo.findInvite('f1', 8n);
    expect(prisma.userInvite.findFirst).toHaveBeenLastCalledWith({ where: { farmId: 'f1', id: 8n } });
    await repo.upsertInvite('f1', 'a@b.c', 'manager', Prisma.DbNull);
    expect(prisma.userInvite.upsert).toHaveBeenCalledWith({
      where: { email: 'a@b.c' },
      update: { farmId: 'f1', role: 'manager', permissions: Prisma.DbNull },
      create: { farmId: 'f1', email: 'a@b.c', role: 'manager', permissions: Prisma.DbNull },
    });
    await repo.updateInvite(8n, 'admin', ['reports']);
    expect(prisma.userInvite.update).toHaveBeenCalledWith({
      where: { id: 8n },
      data: { role: 'admin', permissions: ['reports'] },
    });
    await repo.deleteInvite(8n);
    expect(prisma.userInvite.delete).toHaveBeenCalledWith({ where: { id: 8n } });
  });
});

describe('PeopleController', () => {
  it('reading needs team:read, changes need team:write; delegates to the service', async () => {
    expect(new Reflector().get(PERMISSIONS_KEY, PeopleController)).toEqual(['team:write']);
    expect(new Reflector().get(PERMISSIONS_KEY, PeopleController.prototype.list)).toEqual(['team:read']);
    const svc = {
      list: vi.fn(async () => 'list'),
      invite: vi.fn(async () => 'inv'),
      updateInvite: vi.fn(async () => 'ui'),
      removeInvite: vi.fn(async () => undefined),
      updateMember: vi.fn(async () => 'um'),
      removeMember: vi.fn(async () => undefined),
    };
    const ctl = new PeopleController(svc as unknown as PeopleService);
    const body = { role: 'manager' as const };
    expect(await ctl.list(admin)).toBe('list');
    expect(await ctl.invite(admin, { ...body, email: 'a@b.c' })).toBe('inv');
    expect(await ctl.updateInvite(admin, '8', body)).toBe('ui');
    await ctl.removeInvite(admin, '8');
    expect(await ctl.updateMember(admin, '2', body)).toBe('um');
    await ctl.removeMember(admin, '2');
    expect(svc.removeInvite).toHaveBeenCalledWith(admin, '8');
    expect(svc.removeMember).toHaveBeenCalledWith(admin, '2');
  });
});

describe('people DTOs', () => {
  it('accepts a role with optional known permissions', async () => {
    expect((await check(SetAccessDto, { role: 'admin' })).errors).toHaveLength(0); // old app
    expect((await check(SetAccessDto, { role: 'viewer' })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'owner', permissions: ['field:write', 'sales:read'] })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'manager', permissions: ['work:write', 'sales:read'] })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'manager', permissions: ['work'] })).errors).toHaveLength(0); // old app
    expect((await check(SetAccessDto, { role: 'worker' })).properties).toEqual(['role']);
    expect((await check(SetAccessDto, { role: 'admin', permissions: ['fly'] })).properties).toEqual(['permissions']);
    expect((await check(SetAccessDto, { role: 'admin', permissions: ['work', 'work'] })).properties).toEqual([
      'permissions',
    ]);
  });

  it('needs a real email for an invite', async () => {
    expect((await check(InviteDto, { email: 'a@b.co', role: 'manager' })).errors).toHaveLength(0);
    expect((await check(InviteDto, { email: 'nope', role: 'manager' })).properties).toEqual(['email']);
  });
});
