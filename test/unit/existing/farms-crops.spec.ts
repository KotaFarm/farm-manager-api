import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { FarmsService } from '../../../src/modules/farms/farms.service';
import { FarmsRepository } from '../../../src/modules/farms/farms.repository';
import { FarmsController } from '../../../src/modules/farms/farms.controller';
import { CropsService } from '../../../src/modules/crops/crops.service';
import { CropsRepository } from '../../../src/modules/crops/crops.repository';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';

const user = { id: 'u1' };
const membership = { farmId: 'f1', role: 'admin', farm: { id: 'f1', name: 'Kovana', slug: 'kovana', timezone: 'Asia/Kolkata' } };

describe('FarmsService', () => {
  const repo = {
    firstMemberships: vi.fn(),
    listMembershipsByUser: vi.fn(async () => [membership]),
    findMembership: vi.fn(),
  };
  const svc = new FarmsService(repo as unknown as FarmsRepository);

  it('resolves the requested farm only for members', async () => {
    repo.findMembership.mockResolvedValueOnce(membership);
    expect(await svc.resolveFarmForUser('u1', 'f1')).toBe(membership);
    repo.findMembership.mockResolvedValueOnce(null);
    await expect(svc.resolveFarmForUser('u1', 'f2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('uses the only farm when no farm is named', async () => {
    repo.firstMemberships.mockResolvedValueOnce([membership]);
    expect(await svc.resolveFarmForUser('u1')).toBe(membership);
    expect(repo.firstMemberships).toHaveBeenCalledWith('u1', 2);
    repo.firstMemberships.mockResolvedValueOnce([]);
    await expect(svc.resolveFarmForUser('u1')).rejects.toThrow('User has no farm membership');
  });

  it('refuses to guess for someone in several farms (PICK_FARM)', async () => {
    repo.firstMemberships.mockResolvedValueOnce([membership, { ...membership, farmId: 'f2' }]);
    const err = await svc.resolveFarmForUser('u1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).getResponse()).toMatchObject({ code: 'PICK_FARM' });
  });

  it('names the refusal for a farm the person is not in', async () => {
    repo.findMembership.mockResolvedValueOnce(null);
    const err = await svc.resolveFarmForUser('u1', 'f9').catch((e: unknown) => e);
    expect((err as ForbiddenException).getResponse()).toMatchObject({ code: 'NOT_FARM_MEMBER' });
  });

  it('passes simple reads through', async () => {
    expect(await svc.listMyFarms('u1')).toEqual([membership]);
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
    await repo.firstMemberships('u1', 2);
    await repo.listMembershipsByUser('u1');
    await repo.findMembership('u1', 'f1');
    expect(prisma.farmMembership.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { userId: 'u1', farm: { isActive: true } },
      take: 2,
    }));
    expect(prisma.farmMembership.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { userId: 'u1', farm: { isActive: true } },
    }));
    expect(prisma.farmMembership.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { userId: 'u1', farmId: 'f1', farm: { isActive: true } },
    }));
  });
});

describe('FarmsController', () => {
  it("lists my farms for the switcher, with each farm's time zone (the app counts days in it)", async () => {
    const svc = { listMyFarms: vi.fn(async () => [membership]) };
    const ctl = new FarmsController(svc as unknown as FarmsService);
    expect(await ctl.listMine(user)).toEqual([
      {
        id: 'f1',
        name: 'Kovana',
        slug: 'kovana',
        timezone: 'Asia/Kolkata',
        role: 'owner',
        permissions: ['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write'],
      },
    ]);
  });
});

describe('Crops', () => {
  it('resolves by name or alias, creating new crops when needed', async () => {
    const repo = { findByNameOrAlias: vi.fn(), create: vi.fn(async () => ({ id: 2n })), list: vi.fn(async () => []) };
    const svc = new CropsService(repo as unknown as CropsRepository);
    repo.findByNameOrAlias.mockResolvedValueOnce({ id: 1n });
    expect(await svc.resolveOrCreate('f1', ' Dhaniya ')).toEqual({ id: 1n });
    expect(repo.findByNameOrAlias).toHaveBeenCalledWith('f1', 'Dhaniya');
    repo.findByNameOrAlias.mockResolvedValueOnce(null);
    expect(await svc.resolveOrCreate('f1', 'Kiwi')).toEqual({ id: 2n });
    expect(repo.create).toHaveBeenCalledWith('f1', 'Kiwi', null);
    // A crop typed on a harvest gets its Hindi name from the built-in list.
    repo.findByNameOrAlias.mockResolvedValueOnce(null);
    await svc.resolveOrCreate('f1', 'Bottle Gourd');
    expect(repo.create).toHaveBeenLastCalledWith('f1', 'Bottle Gourd', 'लौकी');
    await svc.list('f1');
    expect(repo.list).toHaveBeenCalledWith('f1', expect.any(Date));
  });

  it('repository queries', async () => {
    const prisma = mockPrisma();
    const repo = new CropsRepository(prisma as unknown as PrismaService);
    await repo.findByNameOrAlias('f1', 'Bhindi');
    expect(prisma.crop.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ farmId: 'f1' }),
    }));
    await repo.create('f1', 'Kiwi');
    expect(prisma.crop.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'Kiwi', localName: null } });
    await repo.list('f1', new Date());
    expect(prisma.crop.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId: 'f1', active: true },
    }));
  });
});
