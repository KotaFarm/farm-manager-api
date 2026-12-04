import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CatalogService } from '../../../src/modules/catalog/catalog.service';
import { CatalogRepository } from '../../../src/modules/catalog/catalog.repository';
import {
  ActivityTypesController,
  ZonesController,
} from '../../../src/modules/catalog/catalog.controllers';
import {
  CatalogQueryDto,
  CreateActivityTypeDto,
  CreateZoneDto,
  UpdateActivityTypeDto,
  UpdateZoneDto,
} from '../../../src/modules/catalog/dto/catalog.dto';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const unique = Object.assign(new Error('dup'), { code: 'P2002' });

function repoMock() {
  return {
    listZones: vi.fn(async () => []),
    findZone: vi.fn(async () => ({ id: 3n })),
    createZone: vi.fn(async () => ({ id: 3n })),
    updateZone: vi.fn(async () => ({ id: 3n })),
    findCrop: vi.fn(async () => ({ id: 9n })),
    listActivityTypes: vi.fn(async () => []),
    findActivityType: vi.fn(async () => ({ id: 4n })),
    createActivityType: vi.fn(async () => ({ id: 4n })),
    updateActivityType: vi.fn(async () => ({ id: 4n })),
  };
}

describe('CatalogService — zones', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: CatalogService;
  beforeEach(() => {
    repo = repoMock();
    svc = new CatalogService(repo as unknown as CatalogRepository);
  });

  it('lists active zones by default', async () => {
    await svc.listZones('f1');
    expect(repo.listZones).toHaveBeenCalledWith('f1', false);
    await svc.listZones('f1', true);
    expect(repo.listZones).toHaveBeenLastCalledWith('f1', true);
  });

  it('creates zones, checking the crop belongs to the farm', async () => {
    await svc.createZone('f1', { name: ' Okra Field ', cropId: '9', sortOrder: 2 });
    expect(repo.findCrop).toHaveBeenCalledWith('f1', 9n);
    expect(repo.createZone).toHaveBeenCalledWith('f1', { name: 'Okra Field', cropId: 9n, sortOrder: 2 });
    await svc.createZone('f1', { name: 'Orchard', area: 1.5 });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ name: 'Orchard', area: 1.5 }));
    await svc.createZone('f1', { name: 'Native forest', description: '  Left wild ' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ description: 'Left wild' }));
    await svc.createZone('f1', { name: 'Beds', area: null });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ area: undefined }));
    await svc.createZone('f1', { name: 'Gourds' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', { name: 'Gourds', cropId: undefined, sortOrder: undefined });
    repo.findCrop.mockResolvedValueOnce(null as never);
    await expect(svc.createZone('f1', { name: 'X', cropId: '1' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('turns duplicate names into 409 and passes other errors on', async () => {
    repo.createZone.mockRejectedValueOnce(unique);
    await expect(svc.createZone('f1', { name: 'X' })).rejects.toThrow('A zone with this name already exists');
    repo.createZone.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createZone('f1', { name: 'X' })).rejects.toThrow('db');
  });

  it('updates zones: crop link set, cleared, or left alone', async () => {
    await svc.updateZone('f1', '3', { cropId: '9', name: ' New ' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ cropId: 9n, name: 'New' }));
    await svc.updateZone('f1', '3', { description: '  ' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ description: null }));
    await svc.updateZone('f1', '3', { description: 'Fruit trees' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ description: 'Fruit trees' }));
    await svc.updateZone('f1', '3', { area: null });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ area: null }));
    await svc.updateZone('f1', '3', { cropId: null });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ cropId: null }));
    await svc.updateZone('f1', '3', { active: false });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, {
      name: undefined, cropId: undefined, active: false, sortOrder: undefined,
    });
    repo.findZone.mockResolvedValueOnce(null as never);
    await expect(svc.updateZone('f1', '3', {})).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CatalogService — activity types', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: CatalogService;
  beforeEach(() => {
    repo = repoMock();
    svc = new CatalogService(repo as unknown as CatalogRepository);
  });

  it('lists, creates and updates', async () => {
    await svc.listActivityTypes('f1');
    expect(repo.listActivityTypes).toHaveBeenCalledWith('f1', false);
    await svc.createActivityType('f1', { name: ' Mulching ', localName: ' मल्चिंग ', icon: 'other' });
    expect(repo.createActivityType).toHaveBeenCalledWith('f1', {
      name: 'Mulching', localName: 'मल्चिंग', icon: 'other', sortOrder: undefined,
    });
    await svc.createActivityType('f1', { name: 'Pruning' });
    expect(repo.createActivityType).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: undefined }));
    await svc.updateActivityType('f1', '4', { active: false, name: ' X ', localName: ' Y ' });
    expect(repo.updateActivityType).toHaveBeenCalledWith(4n, {
      name: 'X', localName: 'Y', icon: undefined, active: false, sortOrder: undefined,
    });
    await svc.updateActivityType('f1', '4', {});
    expect(repo.updateActivityType).toHaveBeenLastCalledWith(4n, expect.objectContaining({ name: undefined }));
  });

  it('404s and 409s', async () => {
    repo.findActivityType.mockResolvedValueOnce(null as never);
    await expect(svc.updateActivityType('f1', '4', {})).rejects.toBeInstanceOf(NotFoundException);
    repo.createActivityType.mockRejectedValueOnce(unique);
    await expect(svc.createActivityType('f1', { name: 'X' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('CatalogRepository', () => {
  let prisma: PrismaMock;
  let repo: CatalogRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new CatalogRepository(prisma as unknown as PrismaService);
  });

  it('zones', async () => {
    await repo.listZones('f1', false);
    expect(prisma.zone.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: true } }));
    await repo.listZones('f1', true);
    expect(prisma.zone.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1' } }));
    await repo.findZone('f1', 3n);
    expect(prisma.zone.findFirst).toHaveBeenCalledWith({ where: { id: 3n, farmId: 'f1' } });
    await repo.createZone('f1', { name: 'Z' });
    expect(prisma.zone.create).toHaveBeenCalledWith(expect.objectContaining({ data: { farmId: 'f1', name: 'Z' } }));
    await repo.updateZone(3n, { active: false });
    expect(prisma.zone.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 3n }, data: { active: false } }));
    await repo.findCrop('f1', 9n);
    expect(prisma.crop.findFirst).toHaveBeenCalledWith({ where: { id: 9n, farmId: 'f1' } });
  });

  it('activity types', async () => {
    await repo.listActivityTypes('f1', false);
    expect(prisma.activityType.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: true } }));
    await repo.listActivityTypes('f1', true);
    expect(prisma.activityType.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1' } }));
    await repo.findActivityType('f1', 4n);
    expect(prisma.activityType.findFirst).toHaveBeenCalledWith({ where: { id: 4n, farmId: 'f1' } });
    await repo.createActivityType('f1', { name: 'T' });
    expect(prisma.activityType.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'T' } });
    await repo.updateActivityType(4n, { name: 'U' });
    expect(prisma.activityType.update).toHaveBeenCalledWith({ where: { id: 4n }, data: { name: 'U' } });
  });
});

describe('catalog controllers', () => {
  const ctx = { farmId: 'f1' } as FarmContext;
  const svc = {
    listZones: vi.fn(async () => 'zones'),
    createZone: vi.fn(async () => 'zone+'),
    updateZone: vi.fn(async () => 'zone~'),
    listActivityTypes: vi.fn(async () => 'types'),
    createActivityType: vi.fn(async () => 'type+'),
    updateActivityType: vi.fn(async () => 'type~'),
  };

  it('zones', async () => {
    const ctl = new ZonesController(svc as unknown as CatalogService);
    expect(await ctl.list(ctx, { includeInactive: true })).toBe('zones');
    expect(svc.listZones).toHaveBeenCalledWith('f1', true);
    expect(await ctl.create(ctx, { name: 'Z' })).toBe('zone+');
    expect(await ctl.update(ctx, '3', { active: false })).toBe('zone~');
  });

  it('activity types', async () => {
    const ctl = new ActivityTypesController(svc as unknown as CatalogService);
    expect(await ctl.list(ctx, {})).toBe('types');
    expect(await ctl.create(ctx, { name: 'T' })).toBe('type+');
    expect(await ctl.update(ctx, '4', {})).toBe('type~');
  });
});

describe('catalog DTOs', () => {
  it('zones', async () => {
    expect((await check(CreateZoneDto, { name: 'Okra Field', cropId: 9 })).instance.cropId).toBe('9');
    expect((await check(CreateZoneDto, { name: '', cropId: 'x' })).properties.sort()).toEqual(['cropId', 'name']);
    expect((await check(CreateZoneDto, { name: 'A', area: 2.5 })).errors).toEqual([]);
    expect((await check(CreateZoneDto, { name: 'A', area: -1 })).properties).toEqual(['area']);
    expect((await check(UpdateZoneDto, { area: null })).errors).toEqual([]);
    expect((await check(UpdateZoneDto, { area: '3' })).properties).toEqual(['area']);
    expect((await check(UpdateZoneDto, { cropId: null })).errors).toHaveLength(0);
    expect((await check(UpdateZoneDto, { cropId: 'x' })).properties).toEqual(['cropId']);
    expect((await check(UpdateZoneDto, { active: false, sortOrder: 1, name: 'N' })).errors).toHaveLength(0);
  });

  it('activity types', async () => {
    expect((await check(CreateActivityTypeDto, { name: 'Weeding', localName: 'निराई', icon: 'weeding', sortOrder: 1 })).errors).toHaveLength(0);
    expect((await check(CreateActivityTypeDto, { name: '' })).properties).toEqual(['name']);
    expect((await check(UpdateActivityTypeDto, { active: 'no' })).properties).toEqual(['active']);
  });

  it('?includeInactive accepts true / "true" only', async () => {
    expect((await check(CatalogQueryDto, { includeInactive: 'true' })).instance.includeInactive).toBe(true);
    expect((await check(CatalogQueryDto, { includeInactive: true })).instance.includeInactive).toBe(true);
    expect((await check(CatalogQueryDto, { includeInactive: 'yes' })).instance.includeInactive).toBe(false);
  });
});
