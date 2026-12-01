import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { FarmsService } from '../../../src/modules/farms/farms.service';
import { FarmsRepository } from '../../../src/modules/farms/farms.repository';
import { FarmsController } from '../../../src/modules/farms/farms.controller';
import { CropsService } from '../../../src/modules/crops/crops.service';
import { CropsRepository } from '../../../src/modules/crops/crops.repository';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';

const user = { id: 'u1' };
const membership = { farmId: 'f1', role: 'admin', farm: { id: 'f1', name: 'Kovana', slug: 'kovana' } };

describe('FarmsService', () => {
  const repo = {
    findMembershipByUser: vi.fn(),
    listMembershipsByUser: vi.fn(async () => [membership]),
    findMembership: vi.fn(),
    findBySlug: vi.fn(async () => ({ id: 'f1' })),
  };
  const svc = new FarmsService(repo as unknown as FarmsRepository);

  it('resolves the requested farm only for members', async () => {
    repo.findMembership.mockResolvedValueOnce(membership);
    expect(await svc.resolveFarmForUser('u1', 'f1')).toBe(membership);
    repo.findMembership.mockResolvedValueOnce(null);
    await expect(svc.resolveFarmForUser('u1', 'f2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('falls back to the primary farm', async () => {
    repo.findMembershipByUser.mockResolvedValueOnce(membership);
    expect(await svc.resolveFarmForUser('u1')).toBe(membership);
    repo.findMembershipByUser.mockResolvedValueOnce(null);
    await expect(svc.resolveFarmForUser('u1')).rejects.toThrow('User has no farm membership');
  });

  it('passes simple reads through', async () => {
    repo.findMembershipByUser.mockResolvedValueOnce(membership);
    expect(await svc.getPrimaryFarm('u1')).toBe(membership);
    expect(await svc.listMyFarms('u1')).toEqual([membership]);
    expect(await svc.findBySlug('kovana')).toEqual({ id: 'f1' });
  });
});

describe('FarmsRepository', () => {
  let prisma: PrismaMock;
  let repo: FarmsRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new FarmsRepository(prisma as unknown as PrismaService);
  });

  it('only ever looks at active farms', async () => {
    await repo.findMembershipByUser('u1');
    await repo.listMembershipsByUser('u1');
    await repo.findMembership('u1', 'f1');
    await repo.findBySlug('kovana');
    expect(prisma.farmMembership.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { userId: 'u1', farm: { isActive: true } },
    }));
    expect(prisma.farmMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', farm: { isActive: true } },
    }));
    expect(prisma.farmMembership.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { userId: 'u1', farmId: 'f1', farm: { isActive: true } },
    }));
    expect(prisma.farm.findFirst).toHaveBeenCalledWith({ where: { slug: 'kovana', isActive: true } });
  });
});

describe('FarmsController', () => {
  it('lists my farms for the switcher', async () => {
    const svc = { listMyFarms: vi.fn(async () => [membership]) };
    const ctl = new FarmsController(svc as unknown as FarmsService);
    expect(await ctl.listMine(user)).toEqual([
      {
        id: 'f1',
        name: 'Kovana',
        slug: 'kovana',
        role: 'admin',
        permissions: [
          'work:read', 'harvests:read', 'plantings:read', 'trees:read', 'sales:read', 'reports:read',
          'workers:write', 'people:write', 'setup:write',
        ],
      },
    ]);
  });
});

describe('Crops', () => {
  it('resolves by name or alias, creating new crops when needed', async () => {
    const repo = { findByNameOrAlias: vi.fn(), create: vi.fn(async () => ({ id: 2n })), list: vi.fn() };
    const svc = new CropsService(repo as unknown as CropsRepository);
    repo.findByNameOrAlias.mockResolvedValueOnce({ id: 1n });
    expect(await svc.resolveOrCreate('f1', ' Dhaniya ')).toEqual({ id: 1n });
    expect(repo.findByNameOrAlias).toHaveBeenCalledWith('f1', 'Dhaniya');
    repo.findByNameOrAlias.mockResolvedValueOnce(null);
    expect(await svc.resolveOrCreate('f1', 'Kiwi')).toEqual({ id: 2n });
    expect(repo.create).toHaveBeenCalledWith('f1', 'Kiwi');
    await svc.list('f1');
    expect(repo.list).toHaveBeenCalledWith('f1');
  });

  it('repository queries', async () => {
    const prisma = mockPrisma();
    const repo = new CropsRepository(prisma as unknown as PrismaService);
    await repo.findByNameOrAlias('f1', 'Bhindi');
    expect(prisma.crop.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ farmId: 'f1' }),
    }));
    await repo.create('f1', 'Kiwi');
    expect(prisma.crop.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'Kiwi' } });
    await repo.list('f1');
    expect(prisma.crop.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId: 'f1', active: true },
    }));
  });
});
