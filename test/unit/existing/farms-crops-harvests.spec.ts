import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { FarmsService } from '../../../src/modules/farms/farms.service';
import { FarmsRepository } from '../../../src/modules/farms/farms.repository';
import { FarmsController } from '../../../src/modules/farms/farms.controller';
import { CropsService } from '../../../src/modules/crops/crops.service';
import { CropsRepository } from '../../../src/modules/crops/crops.repository';
import { CropsController } from '../../../src/modules/crops/crops.controller';
import { HarvestsService } from '../../../src/modules/harvests/harvests.service';
import { HarvestsRepository } from '../../../src/modules/harvests/harvests.repository';
import { HarvestsController } from '../../../src/modules/harvests/harvests.controller';
import { PublicHarvestsController } from '../../../src/modules/harvests/public-harvests.controller';
import { CreateHarvestDto } from '../../../src/modules/harvests/dto/create-harvest.dto';
import { HarvestQueryDto } from '../../../src/modules/harvests/dto/harvest-query.dto';
import { HealthController } from '../../../src/modules/health/health.controller';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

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
    expect(await ctl.listMine(user)).toEqual([{ id: 'f1', name: 'Kovana', slug: 'kovana', role: 'admin' }]);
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

  it('controller lists crops of the resolved farm', async () => {
    const crops = { list: vi.fn(async () => ['tomato']) };
    const farms = { resolveFarmForUser: vi.fn(async () => membership) };
    const ctl = new CropsController(crops as unknown as CropsService, farms as unknown as FarmsService);
    expect(await ctl.list(user, 'f1')).toEqual(['tomato']);
    expect(farms.resolveFarmForUser).toHaveBeenCalledWith('u1', 'f1');
  });
});

describe('Harvests', () => {
  const repo = {
    create: vi.fn(async (x) => x),
    listForFarm: vi.fn(async () => []),
    publicListForFarm: vi.fn(async () => ['public']),
  };
  const crops = { resolveOrCreate: vi.fn(async () => ({ id: 5n })) };
  const farms = {
    resolveFarmForUser: vi.fn(async () => membership),
    findBySlug: vi.fn(),
  };
  const svc = new HarvestsService(
    repo as unknown as HarvestsRepository,
    crops as unknown as CropsService,
    farms as unknown as FarmsService,
  );

  it('creates a harvest in the resolved farm with the resolved crop', async () => {
    const dto = { harvestDate: '2026-04-24', crop: 'Bhindi', weightKg: 3.75, notes: 'n' };
    const out = await svc.create(user, dto as CreateHarvestDto, 'f1');
    expect(out).toEqual(expect.objectContaining({
      farmId: 'f1', cropId: 5n, weightKg: 3.75, createdBy: 'u1', notes: 'n',
    }));
  });

  it('lists for members and publicly by slug', async () => {
    await svc.listForFarm(user, undefined, 10);
    expect(repo.listForFarm).toHaveBeenCalledWith('f1', 10);
    farms.findBySlug.mockResolvedValueOnce({ id: 'f1' });
    expect(await svc.publicListBySlug('kovana', 5)).toEqual(['public']);
    farms.findBySlug.mockResolvedValueOnce(null);
    await expect(svc.publicListBySlug('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('repository writes harvests with and without photos', async () => {
    const prisma = mockPrisma();
    const r = new HarvestsRepository(prisma as unknown as PrismaService);
    const base = { farmId: 'f1', cropId: 1n, harvestDate: new Date(), weightKg: 1 };
    await r.create(base);
    expect(prisma.harvest.create.mock.calls[0][0].data.photos).toBeUndefined();
    await r.create({ ...base, photos: [{ url: 'u1' }, { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c' }] });
    expect(prisma.harvest.create.mock.calls[1][0].data.photos.create).toEqual([
      { url: 'u1', source: PhotoSource.EXTERNAL, caption: undefined, sortOrder: 0 },
      { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c', sortOrder: 1 },
    ]);
    await r.create({ ...base, photos: [] });
    expect(prisma.harvest.create.mock.calls[2][0].data.photos).toBeUndefined();
  });

  it('repository reads with default limits', async () => {
    const prisma = mockPrisma();
    const r = new HarvestsRepository(prisma as unknown as PrismaService);
    await r.listForFarm('f1');
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    await r.publicListForFarm('f1');
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 200 }));
  });

  it('controllers delegate', async () => {
    const s = { create: vi.fn(async () => 'c'), listForFarm: vi.fn(async () => 'l'), publicListBySlug: vi.fn(async () => 'p') };
    const ctl = new HarvestsController(s as unknown as HarvestsService);
    expect(await ctl.create(user, {} as CreateHarvestDto, 'f1')).toBe('c');
    expect(await ctl.list(user, { limit: 3 }, 'f1')).toBe('l');
    expect(s.listForFarm).toHaveBeenCalledWith(user, 'f1', 3);
    const pub = new PublicHarvestsController(s as unknown as HarvestsService);
    expect(await pub.list('kovana', {})).toBe('p');
  });

  it('validates harvest input', async () => {
    const ok = await check(CreateHarvestDto, {
      harvestDate: '2026-04-24', crop: 'Okra', weightKg: 2,
      photos: [{ url: 'https://example.com/p.jpg', source: 'GOOGLE_DRIVE' }],
    });
    expect(ok.errors).toHaveLength(0);
    const bad = await check(CreateHarvestDto, { harvestDate: 'x', crop: '', weightKg: -1 });
    expect(bad.properties.sort()).toEqual(['crop', 'harvestDate', 'weightKg']);
    expect((await check(HarvestQueryDto, { limit: '20' })).instance.limit).toBe(20);
    expect((await check(HarvestQueryDto, { limit: '0' })).properties).toEqual(['limit']);
  });
});

describe('HealthController', () => {
  it('reports ok', () => {
    expect(new HealthController().check()).toEqual({ status: 'ok', ts: expect.any(String) });
  });
});
