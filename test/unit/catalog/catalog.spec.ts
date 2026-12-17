import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistService } from '../../../src/modules/assist/assist.service';
import { HINDI_WAIT_MS } from '../../../src/modules/crops/crops.service';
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

const farm = { farmId: 'f1' } as FarmContext;
const unique = Object.assign(new Error('dup'), { code: 'P2002' });

function repoMock() {
  return {
    listZones: vi.fn(async () => []),
    findZone: vi.fn(async () => ({ id: 3n })),
    createZone: vi.fn(async () => ({ id: 3n })),
    updateZone: vi.fn(async () => ({ id: 3n })),
    findCrop: vi.fn(async () => ({ id: 9n })),
    setZoneLocalNames: vi.fn(async () => []),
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
    await svc.createZone(farm, { name: ' Okra Field ', cropId: '9', sortOrder: 2 });
    expect(repo.findCrop).toHaveBeenCalledWith('f1', 9n);
    expect(repo.createZone).toHaveBeenCalledWith('f1', { name: 'Okra Field', cropId: 9n, sortOrder: 2 });
    await svc.createZone(farm, { name: 'Orchard', area: 1.5 });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ name: 'Orchard', area: 1.5 }));
    await svc.createZone(farm, { name: 'Native forest', description: '  Left wild ' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ description: 'Left wild' }));
    await svc.createZone(farm, { name: 'Beds', area: null });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ area: undefined }));
    await svc.createZone(farm, { name: 'Gourds' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', { name: 'Gourds', cropId: undefined, sortOrder: undefined });
    repo.findCrop.mockResolvedValueOnce(null as never);
    await expect(svc.createZone(farm, { name: 'X', cropId: '1' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('turns duplicate names into 409 and passes other errors on', async () => {
    repo.createZone.mockRejectedValueOnce(unique);
    await expect(svc.createZone(farm, { name: 'X' })).rejects.toThrow('A zone with this name already exists');
    repo.createZone.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createZone(farm, { name: 'X' })).rejects.toThrow('db');
  });

  it('updates zones: crop link set, cleared, or left alone', async () => {
    await svc.updateZone(farm, '3', { cropId: '9', name: ' New ' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ cropId: 9n, name: 'New' }));
    await svc.updateZone(farm, '3', { description: '  ' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ description: null }));
    await svc.updateZone(farm, '3', { description: 'Fruit trees' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ description: 'Fruit trees' }));
    await svc.updateZone(farm, '3', { area: null });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ area: null }));
    await svc.updateZone(farm, '3', { cropId: null });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ cropId: null }));
    await svc.updateZone(farm, '3', { active: false });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, {
      name: undefined, cropId: undefined, active: false, sortOrder: undefined,
    });
    repo.findZone.mockResolvedValueOnce(null as never);
    await expect(svc.updateZone(farm, '3', {})).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CatalogService — zone Hindi names', () => {
  let repo: ReturnType<typeof repoMock>;
  let assist: { zoneHindi: ReturnType<typeof vi.fn> };
  let svc: CatalogService;
  beforeEach(() => {
    repo = repoMock();
    assist = { zoneHindi: vi.fn(async (_f: FarmContext, names: string[]) => names.map((n) => `हिं ${n}`)) };
    svc = new CatalogService(repo as unknown as CatalogRepository, assist as unknown as AssistService);
  });
  afterEach(() => vi.useRealTimers());

  it('on create: keeps typed Hindi, else asks Claude, else saves without', async () => {
    await svc.createZone(farm, { name: 'Okra Field', localName: ' भिंडी खेत ' });
    expect(assist.zoneHindi).not.toHaveBeenCalled();
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: 'भिंडी खेत' }));
    await svc.createZone(farm, { name: ' Okra Field ', localName: ' ' });
    expect(assist.zoneHindi).toHaveBeenLastCalledWith(farm, ['Okra Field']);
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: 'हिं Okra Field' }));
    assist.zoneHindi.mockRejectedValueOnce(new Error('off'));
    await svc.createZone(farm, { name: 'Beds' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: undefined }));
  });

  it('on create: gives up on a slow answer', async () => {
    vi.useFakeTimers();
    assist.zoneHindi.mockReturnValueOnce(new Promise(() => undefined));
    const saving = svc.createZone(farm, { name: 'Beds' });
    await vi.advanceTimersByTimeAsync(HINDI_WAIT_MS);
    await saving;
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: undefined }));
  });

  it('on update: Hindi follows the English', async () => {
    const zone = { id: 3n, name: 'Okra Field', localName: 'भिंडी खेत' };
    repo.findZone.mockResolvedValue(zone as never);
    // Typed Hindi is kept as typed.
    await svc.updateZone(farm, '3', { localName: ' भिंडी ' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: 'भिंडी' }));
    // Nothing about names: no call, nothing changes.
    await svc.updateZone(farm, '3', { active: false });
    expect(assist.zoneHindi).not.toHaveBeenCalled();
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: undefined }));
    // Renamed with the same (or no) Hindi: written again.
    await svc.updateZone(farm, '3', { name: 'Okra Beds', localName: 'भिंडी खेत' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ name: 'Okra Beds', localName: 'हिं Okra Beds' }));
    // Renamed and Claude can't: the old place's Hindi goes.
    assist.zoneHindi.mockRejectedValueOnce(new Error('off'));
    await svc.updateZone(farm, '3', { name: 'Gourds' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: null }));
    // Cleared: written again, or none.
    await svc.updateZone(farm, '3', { localName: '' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: 'हिं Okra Field' }));
    assist.zoneHindi.mockRejectedValueOnce(new Error('off'));
    await svc.updateZone(farm, '3', { localName: '' });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: null }));
    // A zone with none gets one at its next change, else stays as it was.
    repo.findZone.mockResolvedValue({ ...zone, localName: null } as never);
    await svc.updateZone(farm, '3', { sortOrder: 1 });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: 'हिं Okra Field' }));
    assist.zoneHindi.mockRejectedValueOnce(new Error('off'));
    await svc.updateZone(farm, '3', { sortOrder: 1 });
    expect(repo.updateZone).toHaveBeenLastCalledWith(3n, expect.objectContaining({ localName: undefined }));
  });

  it('fills every active zone without Hindi in one call', async () => {
    repo.listZones.mockResolvedValue([
      { id: 1n, name: 'Okra Field', localName: null },
      { id: 2n, name: 'Beds', localName: 'क्यारी' },
      { id: 3n, name: 'Gourds', localName: null },
    ] as never);
    assist.zoneHindi.mockResolvedValueOnce(['भिंडी खेत', null]);
    const list = await svc.fillZoneHindi(farm);
    expect(assist.zoneHindi).toHaveBeenCalledWith(farm, ['Okra Field', 'Gourds']);
    expect(repo.setZoneLocalNames).toHaveBeenCalledWith([{ id: 1n, localName: 'भिंडी खेत' }]);
    expect(list).toHaveLength(3);
    // Claude found nothing: nothing saved.
    assist.zoneHindi.mockResolvedValueOnce([null, null]);
    await svc.fillZoneHindi(farm);
    expect(repo.setZoneLocalNames).toHaveBeenCalledTimes(1);
    // All named already: no call. Refusals are the help's own errors.
    repo.listZones.mockResolvedValue([{ id: 2n, name: 'Beds', localName: 'क्यारी' }] as never);
    await svc.fillZoneHindi(farm);
    expect(assist.zoneHindi).toHaveBeenCalledTimes(2);
    repo.listZones.mockResolvedValue([{ id: 1n, name: 'Okra Field', localName: null }] as never);
    assist.zoneHindi.mockRejectedValueOnce(new Error('ASSIST_OFF'));
    await expect(svc.fillZoneHindi(farm)).rejects.toThrow('ASSIST_OFF');
  });

  it('without the help module, zones save without Hindi', async () => {
    const plain = new CatalogService(repo as unknown as CatalogRepository);
    await plain.createZone(farm, { name: 'Beds' });
    expect(repo.createZone).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: undefined }));
    repo.listZones.mockResolvedValue([{ id: 1n, name: 'Okra Field', localName: null }] as never);
    await plain.fillZoneHindi(farm);
    expect(repo.setZoneLocalNames).not.toHaveBeenCalled();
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
    prisma.$transaction.mockImplementation(async (ops: unknown[]) => ops);
    await repo.setZoneLocalNames([{ id: 1n, localName: 'भिंडी खेत' }]);
    expect(prisma.zone.update).toHaveBeenLastCalledWith({ where: { id: 1n }, data: { localName: 'भिंडी खेत' } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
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
    fillZoneHindi: vi.fn(async () => 'zones+hi'),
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
    expect(await ctl.fillHindi(ctx)).toBe('zones+hi');
    expect(svc.createZone).toHaveBeenCalledWith(ctx, { name: 'Z' });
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
    expect((await check(CreateZoneDto, { name: 'A', localName: 'भिंडी खेत' })).errors).toEqual([]);
    expect((await check(UpdateZoneDto, { localName: 'क'.repeat(81) })).properties).toEqual(['localName']);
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
