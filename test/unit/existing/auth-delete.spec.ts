import { BadGatewayException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from '../../../src/modules/auth/auth.controller';
import { AuthRepository } from '../../../src/modules/auth/auth.repository';
import { AuthService } from '../../../src/modules/auth/auth.service';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

const user = { id: 'u1', email: 'a@b.c' };
const farm = (name: string, others: number) => ({ farm: { name, memberships: Array.from({ length: others }, () => ({ userId: 'u2' })) } });

describe('Delete my account', () => {
  let repo: { soleOwnedFarms: ReturnType<typeof vi.fn>; deleteAccount: ReturnType<typeof vi.fn> };
  let svc: AuthService;
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    repo = { soleOwnedFarms: vi.fn(async () => [] as unknown[]), deleteAccount: vi.fn() };
    svc = new AuthService(repo as unknown as AuthRepository);
    fetchMock = vi.fn(async () => ({ ok: true, status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('SUPABASE_URL', 'https://s.co/');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'srk');
  });

  it('removes the person, then their Google sign-in', async () => {
    repo.soleOwnedFarms.mockResolvedValue([farm('Kovana', 1)]);
    await svc.deleteAccount(user);
    expect(repo.soleOwnedFarms).toHaveBeenCalledWith('u1', ['owner', 'admin']);
    expect(repo.deleteAccount).toHaveBeenCalledWith('u1', 'a@b.c');
    expect(fetchMock).toHaveBeenCalledWith('https://s.co/auth/v1/admin/users/u1', { method: 'DELETE', headers: { apikey: 'srk', Authorization: 'Bearer srk' } });
  });

  it("is refused while they are a farm's only Owner (nothing is deleted)", async () => {
    repo.soleOwnedFarms.mockResolvedValue([farm('Kovana', 0), farm('Other', 1)]);
    await expect(svc.deleteAccount(user)).rejects.toThrow(new ConflictException('You are the only Owner of Kovana. Make someone else an Owner first (Team → People), or write to us to close the farm.'));
    expect(repo.deleteAccount).not.toHaveBeenCalled();
  });

  it('a sign-in already gone is fine; trouble reaching or a refusal can be retried', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(svc.deleteAccount(user)).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(svc.deleteAccount(user)).rejects.toBeInstanceOf(BadGatewayException);
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(svc.deleteAccount(user)).rejects.toThrow('Could not reach the sign-in service. Try again.');
  });

  it('without Supabase set up (local), only the database is touched', async () => {
    vi.stubEnv('SUPABASE_URL', undefined);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    await svc.deleteAccount(user);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('repository: finds sole-owned farms; deletes invite, Google links and profile in one transaction', async () => {
    const prisma = mockPrisma();
    const r = new AuthRepository(prisma as unknown as PrismaService);
    await r.soleOwnedFarms('u1', ['owner', 'admin']);
    expect(prisma.farmMembership.findMany.mock.calls[0][0].where).toEqual({ userId: 'u1', role: { in: ['owner', 'admin'] } });
    expect(prisma.farmMembership.findMany.mock.calls[0][0].select.farm.select.memberships.where).toEqual({ role: { in: ['owner', 'admin'] }, userId: { not: 'u1' } });
    await r.deleteAccount('u1', 'A@b.c');
    expect(prisma.userInvite.deleteMany).toHaveBeenCalledWith({ where: { email: { equals: 'A@b.c', mode: 'insensitive' } } });
    expect(prisma.worker.updateMany).toHaveBeenCalledWith({ where: { authUserId: 'u1' }, data: { authUserId: null } });
    expect(prisma.profile.deleteMany).toHaveBeenCalledWith({ where: { id: 'u1' } });
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(3);
    await r.deleteAccount('u1', undefined);
    expect(prisma.$transaction.mock.calls[1][0]).toHaveLength(2);
  });

  it('controller: DELETE /auth/me', async () => {
    const s = { deleteAccount: vi.fn() };
    await new AuthController(s as unknown as AuthService).deleteMe(user);
    expect(s.deleteAccount).toHaveBeenCalledWith(user);
  });
});
