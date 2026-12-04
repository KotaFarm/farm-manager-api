import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { FarmSetupService, MAX_FARMS_PER_PERSON } from '../../../src/modules/farm-setup/farm-setup.service';
import { FarmSetupRepository, FARM_PROFILE_SELECT } from '../../../src/modules/farm-setup/farm-setup.repository';
import { FarmSetupController } from '../../../src/modules/farm-setup/farm-setup.controller';
import { CreateFarmDto, UpdateFarmProfileDto } from '../../../src/modules/farm-setup/dto/farm-setup.dto';
import { STARTER_WORK_TYPES, cleanNames, freeSlug, slugify, validTimezone } from '../../../src/modules/farm-setup/starter';
import { memberPermissions } from '../../../src/common/auth/permissions';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const user = { id: 'u1', email: 'new@example.com' };
const farmCtx = { farmId: 'f1', role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } } as FarmContext;
const unique = Object.assign(new Error('dup'), { code: 'P2002' });

function repoMock() {
  return {
    countCreatedBy: vi.fn(async () => 0),
    slugsLike: vi.fn(async (): Promise<string[]> => []),
    createFarm: vi.fn(async (f: { slug: string; name: string }) => ({ id: 'f9', name: f.name, slug: f.slug })),
    findProfile: vi.fn(async (): Promise<unknown> => ({ id: 'f1', name: 'Kovana' })),
    updateProfile: vi.fn(async () => ({ id: 'f1' })),
  };
}

describe('starter helpers', () => {
  it('makes short names from farm names', () => {
    expect(slugify('  Green Acres Farm! ')).toBe('green-acres-farm');
    expect(slugify('Café Ñandú')).toBe('cafe-nandu');
    expect(slugify('कोटा फार्म')).toBe('farm');
    expect(slugify('a'.repeat(39) + ' b')).toBe('a'.repeat(39));
  });

  it('picks the first free short name', () => {
    expect(freeSlug('green', [])).toBe('green');
    expect(freeSlug('green', ['green', 'green-2', 'green-4'])).toBe('green-3');
  });

  it('cleans name lists', () => {
    expect(cleanNames(undefined)).toEqual([]);
    expect(cleanNames([' Okra ', 'okra', '', '  ', 'Tomato'])).toEqual(['Okra', 'Tomato']);
  });

  it('knows real time zones', () => {
    expect(validTimezone('Asia/Kolkata')).toBe(true);
    expect(validTimezone('Mars/Base')).toBe(false);
  });

  it('starts every farm with the usual work types, with Hindi names and icons', () => {
    expect(STARTER_WORK_TYPES.map((t) => t.name)).toContain('Weeding');
    for (const t of STARTER_WORK_TYPES) expect(t.localName && t.icon).toBeTruthy();
  });
});

describe('FarmSetupService.create', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: FarmSetupService;
  beforeEach(() => {
    repo = repoMock();
    svc = new FarmSetupService(repo as unknown as FarmSetupRepository);
  });

  it('makes the farm with the caller as Owner and answers like GET /farms', async () => {
    repo.slugsLike.mockResolvedValueOnce(['green-acres']);
    const out = await svc.create(user, {
      name: ' Green Acres ',
      area: 4,
      place: ' Kota ',
      state: '',
      fields: ['Orchard', ' orchard ', 'Beds'],
      crops: ['Okra'],
    });
    expect(repo.slugsLike).toHaveBeenCalledWith('green-acres');
    expect(repo.createFarm).toHaveBeenCalledWith({
      userId: 'u1',
      email: 'new@example.com',
      name: 'Green Acres',
      slug: 'green-acres-2',
      profile: { area: 4, areaUnit: 'acre', place: 'Kota', state: null },
      fields: ['Orchard', 'Beds'],
      crops: ['Okra'],
      workTypes: STARTER_WORK_TYPES,
    });
    expect(out).toEqual({ id: 'f9', name: 'Green Acres', slug: 'green-acres-2', role: 'owner', permissions: memberPermissions('owner') });
  });

  it('keeps a given unit, and sets none without an area', async () => {
    await svc.create(user, { name: 'A', area: 2, areaUnit: 'hectare' });
    expect(repo.createFarm.mock.lastCall?.[0]).toMatchObject({ profile: { area: 2, areaUnit: 'hectare' } });
    await svc.create(user, { name: 'B' });
    expect(repo.createFarm.mock.lastCall?.[0]).toMatchObject({ profile: {}, fields: [], crops: [] });
  });

  it('tries once more with a fresh short name when two people pick it at once', async () => {
    repo.slugsLike.mockResolvedValueOnce([]).mockResolvedValueOnce(['b']);
    repo.createFarm.mockRejectedValueOnce(unique);
    const out = await svc.create(user, { name: 'B' });
    expect(out.slug).toBe('b-2');
    repo.createFarm.mockRejectedValueOnce(new Error('db'));
    await expect(svc.create(user, { name: 'B' })).rejects.toThrow('db');
  });

  it('limits how many farms one person sets up', async () => {
    repo.countCreatedBy.mockResolvedValueOnce(MAX_FARMS_PER_PERSON);
    await expect(svc.create(user, { name: 'X' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.createFarm).not.toHaveBeenCalled();
  });

  it('says whether new farms can be set up', () => {
    expect(svc.signup()).toEqual({ open: true });
    vi.stubEnv('FARM_SIGNUP', 'on');
    expect(svc.signup()).toEqual({ open: true });
    vi.stubEnv('FARM_SIGNUP', 'off');
    expect(svc.signup()).toEqual({ open: false });
  });

  it('can be switched off on the server', async () => {
    vi.stubEnv('FARM_SIGNUP', 'off');
    await expect(svc.create(user, { name: 'X' })).rejects.toThrow("New farms can't be set up right now");
    expect(repo.countCreatedBy).not.toHaveBeenCalled();
  });

  it('checks the time zone and map pin', async () => {
    await expect(svc.create(user, { name: 'X', timezone: 'Mars/Base' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create(user, { name: 'X', latitude: 25 })).rejects.toThrow('Send latitude and longitude together');
    await expect(svc.create(user, { name: 'X', latitude: 25, longitude: null })).rejects.toThrow('together');
    await svc.create(user, { name: 'X', latitude: 25.2, longitude: 75.8, timezone: 'Asia/Kolkata' });
    expect(repo.createFarm.mock.lastCall?.[0]).toMatchObject({ profile: { latitude: 25.2, longitude: 75.8, timezone: 'Asia/Kolkata' } });
  });
});

describe('FarmSetupService profile', () => {
  const repo = repoMock();
  const svc = new FarmSetupService(repo as unknown as FarmSetupRepository);

  it('reads the profile, 404 if the farm is gone', async () => {
    expect(await svc.profile('f1')).toEqual({ id: 'f1', name: 'Kovana' });
    repo.findProfile.mockResolvedValueOnce(null);
    await expect(svc.profile('f1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('changes only what was sent; null or blank clears', async () => {
    await svc.updateProfile('f1', { name: ' Kovana Natural Farm ', place: '  ', country: 'India', latitude: null, longitude: null });
    expect(repo.updateProfile).toHaveBeenLastCalledWith('f1', {
      name: 'Kovana Natural Farm',
      place: null,
      country: 'India',
      latitude: null,
      longitude: null,
    });
    await svc.updateProfile('f1', { area: null, areaUnit: 'hectare' });
    expect(repo.updateProfile).toHaveBeenLastCalledWith('f1', { area: null, areaUnit: 'hectare' });
  });
});

describe('FarmSetupRepository', () => {
  let prisma: PrismaMock;
  let repo: FarmSetupRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new FarmSetupRepository(prisma as unknown as PrismaService);
  });

  it('counts farms a person set up and finds similar short names', async () => {
    prisma.farm.count.mockResolvedValueOnce(2);
    expect(await repo.countCreatedBy('u1')).toBe(2);
    expect(prisma.farm.count).toHaveBeenCalledWith({ where: { createdById: 'u1' } });
    prisma.farm.findMany.mockResolvedValueOnce([{ slug: 'b' }, { slug: 'b-2' }]);
    expect(await repo.slugsLike('b')).toEqual(['b', 'b-2']);
    expect(prisma.farm.findMany).toHaveBeenCalledWith({
      where: { OR: [{ slug: 'b' }, { slug: { startsWith: 'b-' } }] },
      select: { slug: true },
    });
  });

  it('makes the profile, farm, Owner, work types, fields and crops in one transaction', async () => {
    prisma.profile.upsert.mockReturnValueOnce('profile-op');
    prisma.farm.create.mockReturnValueOnce('farm-op');
    prisma.$transaction.mockResolvedValueOnce([{}, { id: 'f9', name: 'B', slug: 'b' }]);
    const farm = await repo.createFarm({
      userId: 'u1',
      email: 'e@x.com',
      name: 'B',
      slug: 'b',
      profile: { area: 3, areaUnit: 'acre' },
      fields: ['Orchard'],
      crops: ['Okra'],
      workTypes: [{ name: 'Weeding', localName: 'निराई', icon: 'weeding' }],
    });
    expect(farm).toEqual({ id: 'f9', name: 'B', slug: 'b' });
    expect(prisma.$transaction).toHaveBeenCalledWith(['profile-op', 'farm-op']);
    expect(prisma.profile.upsert).toHaveBeenCalledWith({ where: { id: 'u1' }, update: {}, create: { id: 'u1', email: 'e@x.com' } });
    expect(prisma.farm.create).toHaveBeenCalledWith({
      data: {
        name: 'B',
        slug: 'b',
        area: 3,
        areaUnit: 'acre',
        createdById: 'u1',
        memberships: { create: { userId: 'u1', role: 'owner' } },
        activityTypes: { createMany: { data: [{ name: 'Weeding', localName: 'निराई', icon: 'weeding', sortOrder: 0 }] } },
        zones: { createMany: { data: [{ name: 'Orchard', sortOrder: 0 }] } },
        crops: { createMany: { data: [{ name: 'Okra' }] } },
      },
      select: { id: true, name: true, slug: true },
    });
  });

  it('reads and writes the profile with display fields only', async () => {
    await repo.findProfile('f1');
    expect(prisma.farm.findUnique).toHaveBeenCalledWith({ where: { id: 'f1' }, select: FARM_PROFILE_SELECT });
    await repo.updateProfile('f1', { name: 'N' });
    expect(prisma.farm.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { name: 'N' }, select: FARM_PROFILE_SELECT });
    expect(Object.keys(FARM_PROFILE_SELECT)).not.toContain('createdById');
  });
});

describe('FarmSetupController', () => {
  it('passes calls to the service with the signed-in user or the request farm', async () => {
    const svc = { create: vi.fn(async () => 'made'), profile: vi.fn(async () => 'p'), updateProfile: vi.fn(async () => 'p2'), signup: vi.fn(() => ({ open: false })) };
    const ctl = new FarmSetupController(svc as unknown as FarmSetupService);
    expect(await ctl.create(user, { name: 'B' })).toBe('made');
    expect(svc.create).toHaveBeenCalledWith(user, { name: 'B' });
    expect(await ctl.profile(farmCtx)).toBe('p');
    expect(svc.profile).toHaveBeenCalledWith('f1');
    expect(await ctl.updateProfile(farmCtx, { area: 2 })).toBe('p2');
    expect(svc.updateProfile).toHaveBeenCalledWith('f1', { area: 2 });
    expect(ctl.signup()).toEqual({ open: false });
  });
});

describe('farm setup DTOs', () => {
  it('needs a name and checks lists and limits', async () => {
    expect((await check(CreateFarmDto, { name: 'B', fields: ['A'], crops: ['Okra'], area: 3.5, areaUnit: 'acre' })).errors).toEqual([]);
    expect((await check(CreateFarmDto, {})).properties).toEqual(['name']);
    const bad = await check(CreateFarmDto, {
      name: 'B',
      fields: 'Orchard',
      crops: [5],
      area: -1,
      areaUnit: 'bigha',
      latitude: 95,
      longitude: 200,
      place: 'x'.repeat(121),
    });
    expect(bad.properties.sort()).toEqual(['area', 'areaUnit', 'crops', 'fields', 'latitude', 'longitude', 'place']);
    expect((await check(CreateFarmDto, { name: 'B', fields: Array(51).fill('a') })).properties).toEqual(['fields']);
  });

  it('accepts nulls to clear profile fields, never an empty name', async () => {
    const ok = await check(UpdateFarmProfileDto, {
      area: null, areaUnit: null, place: null, state: null, country: null, latitude: null, longitude: null,
    });
    expect(ok.errors).toEqual([]);
    expect((await check(UpdateFarmProfileDto, { name: '' })).properties).toEqual(['name']);
    expect((await check(UpdateFarmProfileDto, { timezone: 5 })).properties).toEqual(['timezone']);
  });
});
