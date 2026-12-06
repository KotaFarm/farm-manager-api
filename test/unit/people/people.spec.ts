import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../../src/common/auth/principal';
import { PRESETS } from '../../../src/common/auth/permissions';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import { PeopleService } from '../../../src/modules/people/people.service';
import { PeopleRepository } from '../../../src/modules/people/people.repository';
import { PeopleController } from '../../../src/modules/people/people.controller';
import { InviteDto, SetAccessDto, SetWorkerRoleDto } from '../../../src/modules/people/dto/people.dto';
import type { WorkersService } from '../../../src/modules/workers/workers.service';
import type { WorkerTokenService } from '../../../src/common/auth/worker-token.service';
import { MEMBERS_ONLY_KEY } from '../../../src/common/decorators/can.decorator';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const admin: FarmContext = {
  farmId: 'f1',
  role: 'owner',
  permissions: ['setup:read', 'setup:write'],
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
    findMember: vi.fn(async (_f: string, id: bigint) => ({
      id,
      userId: id === 1n ? 'u1' : 'u2',
      user: { email: 'P@x.y', fullName: null } as { email: string | null; fullName?: string | null } | null,
    })),
    updateMember: vi.fn(async () => 'updated'),
    deleteMember: vi.fn(),
    findInviteByEmail: vi.fn(async () => null as unknown),
    findInvite: vi.fn(async (_f: string, id: bigint) => ({ id, email: 'New@x.y' })),
    upsertInvite: vi.fn(async () => 'invite'),
    updateInvite: vi.fn(async () => 'invite-updated'),
    deleteInvite: vi.fn(),
    addMember: vi.fn(async () => 'member-now'),
  };
}

function workersMock() {
  return {
    invite: vi.fn(async () => 'worker-invited'),
    assignGmail: vi.fn(async () => 'worker'),
    gmailOf: vi.fn(async () => ({ email: 'r@gmail.com', userId: null as string | null })),
    linkedAccount: vi.fn(async () => null as string | null),
    retire: vi.fn(async () => 'retired'),
  };
}

describe('PeopleService', () => {
  let repo: ReturnType<typeof repoMock>;
  let workers: ReturnType<typeof workersMock>;
  let svc: PeopleService;
  let tokens: { signMemberPreview: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    repo = repoMock();
    workers = workersMock();
    tokens = { signMemberPreview: vi.fn(async () => ({ token: 'peek', expiresAt: new Date(0) })) };
    svc = new PeopleService(
      repo as unknown as PeopleRepository,
      workers as unknown as WorkersService,
      tokens as unknown as WorkerTokenService,
    );
  });

  describe('"View as" one person', () => {
    it('gives the Owner a read-only login as that member, with their name and role', async () => {
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', role: 'supervisor', user: { email: 'm@x.y', fullName: ' Sita ' } } as never);
      expect(await svc.preview(admin, '2')).toEqual({
        token: 'peek',
        expiresAt: new Date(0),
        member: { id: 2n, name: 'Sita' },
        role: 'manager',
        permissions: PRESETS.manager,
        preview: true,
      });
      expect(repo.findMember).toHaveBeenCalledWith('f1', 2n);
      expect(tokens.signMemberPreview).toHaveBeenCalledWith({ userId: 'u2', farmId: 'f1' });
      // Nothing about either person changes.
      expect(repo.updateMember).not.toHaveBeenCalled();
    });

    it('names them by email, else "Someone"; refuses yourself and people not on the farm', async () => {
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', role: 'viewer', user: { email: 'm@x.y', fullName: null } } as never);
      expect((await svc.preview(admin, '2')).member.name).toBe('m@x.y');
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', role: 'viewer', user: null } as never);
      expect((await svc.preview(admin, '2')).member.name).toBe('Someone');
      await expect(svc.preview(admin, '1')).rejects.toBeInstanceOf(BadRequestException);
      repo.findMember.mockResolvedValueOnce(null as never);
      await expect(svc.preview(admin, '9')).rejects.toBeInstanceOf(NotFoundException);
      expect(tokens.signMemberPreview).toHaveBeenCalledTimes(2);
    });
  });

  describe('Worker as a role', () => {
    it('inviting with role Worker gives the Gmail to a worker (name from the form, or the email)', async () => {
      expect(await svc.invite(admin, { email: ' Ram@Gmail.com ', role: 'worker', name: ' Ram ' })).toBe('worker-invited');
      expect(workers.invite).toHaveBeenCalledWith('f1', { email: 'ram@gmail.com', name: 'Ram' });
      await svc.invite(admin, { email: 'sita.devi@gmail.com', role: 'worker' });
      expect(workers.invite).toHaveBeenLastCalledWith('f1', { email: 'sita.devi@gmail.com', name: 'sita.devi' });
      expect(repo.upsertInvite).not.toHaveBeenCalled();
    });

    it('changing an invite to Worker links or makes the worker, then deletes the invite', async () => {
      expect(await svc.updateInvite(admin, '8', { role: 'worker' })).toBe('worker');
      expect(workers.assignGmail).toHaveBeenCalledWith('f1', 'new@x.y', { name: 'New' });
      expect(repo.deleteInvite).toHaveBeenCalledWith(8n);
      expect(repo.updateInvite).not.toHaveBeenCalled();
    });

    it('changing a member to Worker: worker first (named after them), then their member access goes', async () => {
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', user: { email: 'Ajay@Gmail.com', fullName: ' Ajay Kumar ' } });
      expect(await svc.updateMember(admin, '2', { role: 'worker' })).toBe('worker');
      expect(workers.assignGmail).toHaveBeenCalledWith('f1', 'ajay@gmail.com', { name: 'Ajay Kumar' });
      expect(repo.deleteMember).toHaveBeenCalledWith(2n, 'f1', 'ajay@gmail.com');
      expect(workers.assignGmail.mock.invocationCallOrder[0]).toBeLessThan(repo.deleteMember.mock.invocationCallOrder[0]);
      // No name on the profile: the start of the email.
      await svc.updateMember(admin, '2', { role: 'worker' });
      expect(workers.assignGmail).toHaveBeenLastCalledWith('f1', 'p@x.y', { name: 'p' });
    });

    it('if the worker side is refused, the member keeps their access', async () => {
      workers.assignGmail.mockRejectedValueOnce(new ConflictException('Sita already uses this Gmail'));
      await expect(svc.updateMember(admin, '2', { role: 'worker' })).rejects.toThrow('Sita already uses this Gmail');
      expect(repo.deleteMember).not.toHaveBeenCalled();
    });

    it("you can't make yourself a worker, and a member with no email can't be one", async () => {
      await expect(svc.updateMember(admin, '1', { role: 'worker' })).rejects.toBeInstanceOf(ForbiddenException);
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', user: { email: null } });
      await expect(svc.updateMember(admin, '2', { role: 'worker' })).rejects.toBeInstanceOf(BadRequestException);
      repo.findMember.mockResolvedValueOnce({ id: 2n, userId: 'u2', user: null });
      await expect(svc.updateMember(admin, '2', { role: 'worker' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('a worker given a member role: their Gmail is invited with it, then the worker is turned off', async () => {
      expect(await svc.setWorkerRole(admin, 'w1', { role: 'manager' })).toBe('invite');
      expect(workers.gmailOf).toHaveBeenCalledWith('f1', 'w1');
      expect(repo.upsertInvite).toHaveBeenCalledWith('f1', 'r@gmail.com', 'manager', Prisma.DbNull);
      expect(workers.retire).toHaveBeenCalledWith('f1', 'w1');
    });

    it('a worker who signed in with Google becomes a member at once (tasks see a new Manager straight away)', async () => {
      workers.gmailOf.mockResolvedValueOnce({ email: 'Yogi@gmail.com', userId: 'u-9' });
      expect(await svc.setWorkerRole(admin, 'w1', { role: 'manager' })).toBe('member-now');
      expect(repo.addMember).toHaveBeenCalledWith('f1', 'u-9', 'Yogi@gmail.com', 'manager');
      expect(repo.upsertInvite).not.toHaveBeenCalled();
      expect(workers.retire).toHaveBeenCalledWith('f1', 'w1');
    });

    it('an invite for a former worker who signed in with Google becomes a member when its role is changed', async () => {
      workers.linkedAccount.mockResolvedValueOnce('u-9');
      expect(await svc.updateInvite(admin, '8', { role: 'manager' })).toBe('member-now');
      expect(workers.linkedAccount).toHaveBeenCalledWith('f1', 'New@x.y');
      expect(repo.addMember).toHaveBeenCalledWith('f1', 'u-9', 'New@x.y', 'manager');
      expect(repo.updateInvite).not.toHaveBeenCalled();
    });

    it('keeps the stored spelling of an existing invite here; another farm\'s invite is refused', async () => {
      repo.findInviteByEmail.mockResolvedValueOnce({ farmId: 'f1', email: 'R@gmail.com' });
      await svc.setWorkerRole(admin, 'w1', { role: 'viewer' });
      expect(repo.upsertInvite).toHaveBeenCalledWith('f1', 'R@gmail.com', 'viewer', Prisma.DbNull);
      repo.findInviteByEmail.mockResolvedValueOnce({ farmId: 'f2', email: 'r@gmail.com' });
      await expect(svc.setWorkerRole(admin, 'w1', { role: 'viewer' })).rejects.toBeInstanceOf(ConflictException);
      expect(workers.retire).toHaveBeenCalledTimes(1);
    });

    it('Worker for a worker changes nothing', async () => {
      expect(await svc.setWorkerRole(admin, 'w1', { role: 'worker' })).toEqual({ role: 'worker' });
      expect(repo.upsertInvite).not.toHaveBeenCalled();
      expect(workers.retire).not.toHaveBeenCalled();
    });
  });

  it("lists members and unused invites with their role's abilities (old Custom lists ignored), and the roles", async () => {
    const out = await svc.list(admin);
    expect(out.members).toEqual([
      expect.objectContaining({ id: 1n, role: 'owner', permissions: PRESETS.owner, isYou: true, name: 'Gagan' }),
      expect.objectContaining({ id: 2n, role: 'manager', permissions: PRESETS.manager, isYou: false }),
    ]);
    // The invite for someone who already joined is left out.
    expect(out.invites).toEqual([{ id: 8n, email: 'new@x.y', role: 'manager', permissions: PRESETS.manager }]);
    expect(out.roles).toEqual(['owner', 'manager', 'office', 'viewer']);
    expect(out.presets.office).toEqual(['team:write', 'hours:read']);
    expect((await svc.list(asWorker)).members.every((m) => !m.isYou)).toBe(true);
  });

  it('invites an email to this farm with a role', async () => {
    await svc.invite(admin, { email: ' New@X.y ', role: 'manager' });
    expect(repo.upsertInvite).toHaveBeenCalledWith('f1', 'new@x.y', 'manager', Prisma.DbNull);
    repo.findInviteByEmail.mockResolvedValueOnce({ email: 'New@X.y', farmId: 'f1' });
    // An older app still sends 'admin' and a Custom list: saved as Owner, the list dropped.
    await svc.invite(admin, { email: 'new@x.y', role: 'admin', permissions: ['setup:write', 'work:read', 'harvests:write'] });
    expect(repo.upsertInvite).toHaveBeenLastCalledWith('f1', 'New@X.y', 'owner', Prisma.DbNull);
    await svc.invite(admin, { email: 'office@x.y', role: 'office' });
    expect(repo.upsertInvite).toHaveBeenLastCalledWith('f1', 'office@x.y', 'office', Prisma.DbNull);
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

  it("changes another person's role (clearing any old Custom list), or removes them", async () => {
    expect(await svc.updateMember(admin, '2', { role: 'office', permissions: ['sales:read'] })).toBe('updated');
    expect(repo.updateMember).toHaveBeenCalledWith(2n, 'office', Prisma.DbNull);
    await svc.removeMember(admin, '2');
    expect(repo.deleteMember).toHaveBeenCalledWith(2n, admin.farmId, 'P@x.y');
    repo.findMember.mockResolvedValueOnce({ id: 4n, userId: 'u4', user: null });
    await svc.removeMember(admin, '4'); // no profile email: nothing to match an invite by
    expect(repo.deleteMember).toHaveBeenCalledWith(4n, admin.farmId, null);
    repo.findMember.mockResolvedValue(null as never);
    await expect(svc.updateMember(admin, '3', { role: 'admin' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets you stay Owner, but not step down or remove yourself', async () => {
    await svc.updateMember(admin, '1', { role: 'owner' });
    expect(repo.updateMember).toHaveBeenCalledWith(1n, 'owner', Prisma.DbNull);
    await svc.updateMember(admin, '1', { role: 'admin' }); // Owner's old name
    await expect(svc.updateMember(admin, '1', { role: 'manager' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.updateMember(admin, '1', { role: 'office' })).rejects.toThrow('stop being an Owner');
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
      include: { user: { select: { email: true, fullName: true } } },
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

  it('makes a known Google account a member now, like their sign-in would, in one transaction', async () => {
    prisma.profile.upsert.mockReturnValue('profile');
    prisma.farmMembership.upsert.mockReturnValue('member');
    prisma.userInvite.deleteMany.mockReturnValue('drop-invite');
    prisma.$transaction.mockResolvedValueOnce(['p', 'the-member', 'd']);
    expect(await repo.addMember('f1', 'u-9', 'Yogi@gmail.com', 'manager')).toBe('the-member');
    expect(prisma.profile.upsert).toHaveBeenCalledWith({ where: { id: 'u-9' }, create: { id: 'u-9', email: 'Yogi@gmail.com' }, update: {} });
    expect(prisma.farmMembership.upsert).toHaveBeenCalledWith({
      where: { userId_farmId: { userId: 'u-9', farmId: 'f1' } },
      create: { userId: 'u-9', farmId: 'f1', role: 'manager' },
      update: { role: 'manager', permissions: Prisma.DbNull },
    });
    expect(prisma.userInvite.deleteMany).toHaveBeenCalledWith({ where: { email: { equals: 'Yogi@gmail.com', mode: 'insensitive' } } });
    expect(prisma.$transaction).toHaveBeenLastCalledWith(['profile', 'member', 'drop-invite']);
  });
});

describe('PeopleController', () => {
  it('is for Owners only (setup:write); delegates to the service', async () => {
    expect(new Reflector().get(PERMISSIONS_KEY, PeopleController)).toEqual(['setup:write']);
    expect(new Reflector().get(PERMISSIONS_KEY, PeopleController.prototype.list)).toBeUndefined();
    const svc = {
      list: vi.fn(async () => 'list'),
      invite: vi.fn(async () => 'inv'),
      updateInvite: vi.fn(async () => 'ui'),
      removeInvite: vi.fn(async () => undefined),
      updateMember: vi.fn(async () => 'um'),
      removeMember: vi.fn(async () => undefined),
      setWorkerRole: vi.fn(async () => 'swr'),
      preview: vi.fn(async () => 'peek'),
    };
    const ctl = new PeopleController(svc as unknown as PeopleService);
    const body = { role: 'manager' as const };
    expect(await ctl.list(admin)).toBe('list');
    expect(await ctl.invite(admin, { ...body, email: 'a@b.c' })).toBe('inv');
    expect(await ctl.updateInvite(admin, '8', body)).toBe('ui');
    await ctl.removeInvite(admin, '8');
    expect(await ctl.updateMember(admin, '2', body)).toBe('um');
    await ctl.removeMember(admin, '2');
    expect(await ctl.setWorkerRole(admin, 'w1', { role: 'viewer' })).toBe('swr');
    expect(svc.setWorkerRole).toHaveBeenCalledWith(admin, 'w1', { role: 'viewer' });
    expect(svc.removeInvite).toHaveBeenCalledWith(admin, '8');
    expect(svc.removeMember).toHaveBeenCalledWith(admin, '2');
    expect(await ctl.preview(admin, '2')).toBe('peek');
    expect(svc.preview).toHaveBeenCalledWith(admin, '2');
    // Google sign-ins only: a preview can't start another preview (it can't POST anyway).
    expect(new Reflector().get(MEMBERS_ONLY_KEY, PeopleController.prototype.preview)).toBe(true);
  });
});

describe('people DTOs', () => {
  it('accepts a role with optional known permissions', async () => {
    expect((await check(SetAccessDto, { role: 'admin' })).errors).toHaveLength(0); // old app
    expect((await check(SetAccessDto, { role: 'viewer' })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'owner', permissions: ['field:write', 'sales:read'] })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'manager', permissions: ['work:write', 'sales:read'] })).errors).toHaveLength(0);
    expect((await check(SetAccessDto, { role: 'manager', permissions: ['work'] })).errors).toHaveLength(0); // old app
    expect((await check(SetAccessDto, { role: 'worker' })).errors).toHaveLength(0); // moves them to a worker
    expect((await check(SetAccessDto, { role: 'boss' })).properties).toEqual(['role']);
    expect((await check(SetWorkerRoleDto, { role: 'manager' })).errors).toHaveLength(0);
    expect((await check(SetWorkerRoleDto, { role: 'boss' })).properties).toEqual(['role']);
    expect((await check(SetAccessDto, { role: 'admin', permissions: ['fly'] })).properties).toEqual(['permissions']);
    expect((await check(SetAccessDto, { role: 'admin', permissions: ['work', 'work'] })).properties).toEqual([
      'permissions',
    ]);
  });

  it('needs a real email for an invite', async () => {
    expect((await check(InviteDto, { email: 'a@b.co', role: 'manager' })).errors).toHaveLength(0);
    expect((await check(InviteDto, { email: 'nope', role: 'manager' })).properties).toEqual(['email']);
    expect((await check(InviteDto, { email: 'a@b.co', role: 'worker', name: 'Ram' })).errors).toHaveLength(0);
    expect((await check(InviteDto, { email: 'a@b.co', role: 'worker', name: 'x'.repeat(61) })).properties).toEqual(['name']);
  });
});
