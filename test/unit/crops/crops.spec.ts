import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { CropsService, HINDI_WAIT_MS } from '../../../src/modules/crops/crops.service';
import type { AssistService } from '../../../src/modules/assist/assist.service';
import { hindiCropName } from '../../../src/modules/crops/hindi-names';
import { CropsRepository } from '../../../src/modules/crops/crops.repository';
import { CropsController } from '../../../src/modules/crops/crops.controller';
import { CreateCropDto, CropQueryDto, UpdateCropDto } from '../../../src/modules/crops/dto/crop.dto';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const none = { harvests: 0, sales: 0, plantings: 0, trees: 0, zones: 0 };
const okra = { id: 5n, name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE', active: true, description: null, localDescription: null, _count: none };
const farm = { farmId: 'f1', principal: { kind: 'member', userId: 'u1' } } as unknown as FarmContext;

function repoMock() {
  return {
    findByNameOrAlias: vi.fn(async (): Promise<unknown> => null),
    create: vi.fn(),
    list: vi.fn(async () => []),
    listAll: vi.fn(async (): Promise<unknown[]> => []),
    find: vi.fn(async (): Promise<unknown> => okra),
    add: vi.fn(async () => ({ id: 6n })),
    update: vi.fn(async () => ({ id: 5n })),
    delete: vi.fn(async () => ({ id: 5n })),
  };
}

describe('CropsService — managing the list', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: CropsService;
  beforeEach(() => {
    repo = repoMock();
    svc = new CropsService(repo as unknown as CropsRepository);
  });

  it('lists every crop with how many records use it', async () => {
    repo.listAll.mockResolvedValueOnce([{ ...okra, _count: { harvests: 3, sales: 2, plantings: 1, trees: 0, zones: 1 } }]);
    expect(await svc.listAll('f1')).toEqual([
      { id: 5n, name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE', active: true, description: null, localDescription: null, uses: 7 },
    ]);
    expect(repo.listAll).toHaveBeenCalledWith('f1');
  });

  it('adds a crop, trimming names; a Hindi name left out comes from the built-in list, else none', async () => {
    await svc.create(farm, { name: ' Kiwi ', localName: ' कीवी ', category: 'FRUIT' as never });
    expect(repo.findByNameOrAlias).toHaveBeenCalledWith('f1', 'Kiwi');
    expect(repo.add).toHaveBeenCalledWith('f1', { name: 'Kiwi', localName: 'कीवी', category: 'FRUIT', notes: null, description: null, localDescription: null, shelfLifeDays: null });
    await svc.create(farm, { name: 'Fig', localName: ' ' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', { name: 'Fig', localName: 'अंजीर', category: undefined, notes: null, description: null, localDescription: null, shelfLifeDays: null });
    await svc.create(farm, { name: 'Kiwi' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ name: 'Kiwi', localName: null }));
  });

  it('keeps notes on a new crop, trimmed; blank notes are none', async () => {
    await svc.create(farm, { name: 'Kiwi', notes: '  Hayward, seed from Pune  ' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ name: 'Kiwi', notes: 'Hayward, seed from Pune' }));
    await svc.create(farm, { name: 'Fig', notes: '   ' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ notes: null }));
  });

  it('keeps the public description, shelf life and stock override; blank / null clears', async () => {
    await svc.create(farm, { name: 'Kiwi', description: '  Sweet and tangy ', shelfLifeDays: 7 });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ description: 'Sweet and tangy', shelfLifeDays: 7 }));
    await svc.update(farm, '5', { description: ' Tender pods ', shelfLifeDays: 4, stockOverride: 'OUT_OF_STOCK' as never });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ description: 'Tender pods', shelfLifeDays: 4, stockOverride: 'OUT_OF_STOCK' }), undefined);
    await svc.update(farm, '5', { description: '  ', shelfLifeDays: null, stockOverride: null });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ description: null, shelfLifeDays: null, stockOverride: null }), undefined);
  });

  it('refuses a name already on the list (or an alias), saying when it is hidden', async () => {
    repo.findByNameOrAlias.mockResolvedValueOnce({ ...okra });
    await expect(svc.create(farm, { name: 'bhindi' })).rejects.toThrow('"Okra" is already on the list');
    repo.findByNameOrAlias.mockResolvedValueOnce({ ...okra, active: false });
    await expect(svc.create(farm, { name: 'okra' })).rejects.toThrow('"Okra" is already on the list (hidden: show it again)');
    expect(repo.add).not.toHaveBeenCalled();
  });

  it('turns a racing duplicate into 409 and passes other errors on', async () => {
    repo.add.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(svc.create(farm, { name: 'X' })).rejects.toThrow('A crop with this name already exists');
    repo.add.mockRejectedValueOnce(new Error('db'));
    await expect(svc.create(farm, { name: 'X' })).rejects.toThrow('db');
  });

  it('renames in place (records link by id) and keeps the old name as an alias', async () => {
    await svc.update(farm, '5', { name: ' Lady Finger ' });
    expect(repo.find).toHaveBeenCalledWith('f1', 5n);
    expect(repo.update).toHaveBeenCalledWith(
      5n,
      { name: 'Lady Finger', localName: undefined, category: undefined, notes: undefined, description: undefined, localDescription: undefined, shelfLifeDays: undefined, stockOverride: undefined, active: undefined },
      'Okra',
    );
  });

  it('a case-only rename keeps no alias; the same name changes nothing', async () => {
    await svc.update(farm, '5', { name: 'OKRA' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ name: 'OKRA' }), undefined);
    // A cleared Hindi name is filled in again (here: the same one, so nothing changes).
    await svc.update(farm, '5', { name: 'Okra', localName: '', category: 'HERB' as never, active: true });
    expect(repo.findByNameOrAlias).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenLastCalledWith(5n, { name: undefined, localName: undefined, category: 'HERB', notes: undefined, description: undefined, localDescription: undefined, shelfLifeDays: undefined, stockOverride: undefined, active: true }, undefined);
  });

  it('a rename may take one of its own aliases, never another crop’s name', async () => {
    repo.findByNameOrAlias.mockResolvedValueOnce({ ...okra });
    await svc.update(farm, '5', { name: 'Bhindi' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ name: 'Bhindi' }), 'Okra');
    repo.findByNameOrAlias.mockResolvedValueOnce({ id: 8n, name: 'Brinjal' });
    await expect(svc.update(farm, '5', { name: 'Baingan' })).rejects.toThrow('"Brinjal" is already on the list');
  });

  it('hides or shows a crop again', async () => {
    await svc.update(farm, '5', { active: false });
    expect(repo.update).toHaveBeenLastCalledWith(5n, { name: undefined, localName: undefined, category: undefined, notes: undefined, description: undefined, localDescription: undefined, shelfLifeDays: undefined, stockOverride: undefined, active: false }, undefined);
  });

  it('changes notes without renaming; an empty string clears them', async () => {
    await svc.update(farm, '5', { notes: ' Bought from Kota market ' });
    expect(repo.findByNameOrAlias).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ name: undefined, notes: 'Bought from Kota market' }), undefined);
    await svc.update(farm, '5', { notes: '' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ notes: null }), undefined);
  });

  it('404s for a crop on another farm', async () => {
    repo.find.mockResolvedValue(null);
    await expect(svc.update(farm, '9', {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.remove('f1', '9')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes an unused crop', async () => {
    expect(await svc.remove('f1', '5')).toEqual({ removed: 'deleted' });
    expect(repo.delete).toHaveBeenCalledWith(5n);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('hides a crop that records use, never deleting them', async () => {
    repo.find.mockResolvedValueOnce({ ...okra, _count: { ...none, harvests: 12 } });
    expect(await svc.remove('f1', '5')).toEqual({ removed: 'hidden' });
    expect(repo.delete).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith(5n, { active: false });
  });

  it('hides instead when a record arrived just before the delete; other errors pass on', async () => {
    repo.delete.mockRejectedValueOnce(Object.assign(new Error('fk'), { code: 'P2003' }));
    expect(await svc.remove('f1', '5')).toEqual({ removed: 'hidden' });
    repo.delete.mockRejectedValueOnce(new Error('db'));
    await expect(svc.remove('f1', '5')).rejects.toThrow('db');
    repo.delete.mockRejectedValueOnce(null);
    await expect(svc.remove('f1', '5')).rejects.toBeNull();
  });

  it('conflict errors are ConflictException', async () => {
    repo.findByNameOrAlias.mockResolvedValueOnce({ ...okra });
    await expect(svc.create(farm, { name: 'Okra' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('CropsService — Hindi names and descriptions', () => {
  let repo: ReturnType<typeof repoMock>;
  let assist: { cropHindi: ReturnType<typeof vi.fn> };
  let svc: CropsService;
  beforeEach(() => {
    repo = repoMock();
    assist = { cropHindi: vi.fn(async () => ({ localName: 'कीवी', localDescription: 'मीठा और खट्टा' })) };
    svc = new CropsService(repo as unknown as CropsRepository, assist as unknown as AssistService);
  });

  it('asks Claude only for what the built-in list and the owner left empty', async () => {
    await svc.create(farm, { name: 'Kiwi', description: ' Sweet and tangy ' });
    expect(assist.cropHindi).toHaveBeenLastCalledWith(farm, { name: 'Kiwi', description: 'Sweet and tangy' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: 'कीवी', description: 'Sweet and tangy', localDescription: 'मीठा और खट्टा' }));
    await svc.create(farm, { name: 'Tomatoes', description: 'Red', localDescription: ' लाल ' });
    expect(assist.cropHindi).toHaveBeenCalledTimes(1);
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: 'टमाटर', localDescription: 'लाल' }));
    await svc.create(farm, { name: 'Okra', description: 'Tender' });
    expect(assist.cropHindi).toHaveBeenLastCalledWith(farm, { description: 'Tender' });
  });

  it('saves without Hindi when Claude is off, fails or is slow', async () => {
    assist.cropHindi.mockRejectedValueOnce(new Error('off'));
    await svc.create(farm, { name: 'Kiwi' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: null }));
    assist.cropHindi.mockResolvedValueOnce({ localName: null, localDescription: null });
    await svc.create(farm, { name: 'Kiwi', description: 'x' });
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: null, localDescription: null }));
    vi.useFakeTimers();
    assist.cropHindi.mockReturnValueOnce(new Promise(() => undefined));
    const saving = svc.create(farm, { name: 'Kiwi' });
    await vi.advanceTimersByTimeAsync(HINDI_WAIT_MS);
    await saving;
    vi.useRealTimers();
    expect(repo.add).toHaveBeenLastCalledWith('f1', expect.objectContaining({ localName: null }));
  });

  it('redoes Hindi when its English changes and the Hindi was left as it was; typed Hindi wins', async () => {
    const kiwi = { ...okra, name: 'Kiwi', localName: 'पुराना', description: 'Old', localDescription: 'पुराना विवरण' };
    repo.find.mockResolvedValue(kiwi);
    await svc.update(farm, '5', { name: 'Gold Kiwi', localName: 'पुराना', description: 'Sweet and tangy' });
    expect(assist.cropHindi).toHaveBeenLastCalledWith(farm, { name: 'Gold Kiwi', description: 'Sweet and tangy' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ localName: 'कीवी', localDescription: 'मीठा और खट्टा' }), 'Kiwi');
    await svc.update(farm, '5', { name: 'Gold Kiwi', localName: 'सुनहरा कीवी', description: 'New', localDescription: 'नया' });
    expect(assist.cropHindi).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ localName: 'सुनहरा कीवी', localDescription: 'नया' }), 'Kiwi');
    // An emptied Hindi description is written again from the description.
    repo.find.mockResolvedValueOnce({ ...kiwi, name: 'Gold Kiwi', localName: 'कीवी', description: 'Sweet and tangy', localDescription: 'पुराना' });
    await svc.update(farm, '5', { localDescription: '' });
    expect(assist.cropHindi).toHaveBeenLastCalledWith(farm, { description: 'Sweet and tangy' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ localName: undefined, localDescription: 'मीठा और खट्टा' }), undefined);
    // No description: no Hindi description either.
    await svc.update(farm, '5', { description: '' });
    expect(repo.update).toHaveBeenLastCalledWith(5n, expect.objectContaining({ description: null, localDescription: null, localName: undefined }), undefined);
  });
});

describe('hindiCropName', () => {
  it('finds common crops by English or Hindi-in-Latin name, plurals too', () => {
    expect(hindiCropName(' Bottle  gourd ')).toBe('लौकी');
    expect(hindiCropName('Tomatoes')).toBe('टमाटर');
    expect(hindiCropName('Peanuts')).toBe('मूंगफली');
    expect(hindiCropName('bhindi')).toBe('भिंडी');
    expect(hindiCropName('Kiwi')).toBeNull();
    expect(hindiCropName('  ')).toBeNull();
    expect(hindiCropName('constructor')).toBeNull();
  });
});

describe('CropsService — the list for pickers', () => {
  it("gives each crop the farm's harvests of the last 30 days, never more", async () => {
    const repo = repoMock();
    repo.list.mockResolvedValueOnce([{ id: 5n, name: 'Okra', localName: null, category: 'VEGETABLE', _count: { harvests: 4 } }] as never);
    const svc = new CropsService(repo as unknown as CropsRepository);
    const now = new Date('2026-12-03T00:00:00Z');
    expect(await svc.list('f1', now)).toEqual([{ id: 5n, name: 'Okra', localName: null, category: 'VEGETABLE', recentHarvests: 4 }]);
    expect(repo.list).toHaveBeenCalledWith('f1', new Date('2026-11-03T00:00:00Z'));
    await svc.list('f1');
    expect((repo.list.mock.calls[1] as unknown[])[1]).toBeInstanceOf(Date);
  });
});

describe('CropsRepository — managing the list', () => {
  it('lists active crops with a count of recent harvests only', async () => {
    const prisma = mockPrisma();
    const repo = new CropsRepository(prisma as unknown as PrismaService);
    const since = new Date('2026-11-03T00:00:00Z');
    await repo.list('f1', since);
    expect(prisma.crop.findMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, localName: true, category: true, _count: { select: { harvests: { where: { harvestDate: { gte: since } } } } } },
    });
  });

  it('lists all with usage counts, finds within the farm, adds, updates, deletes', async () => {
    const prisma = mockPrisma();
    const repo = new CropsRepository(prisma as unknown as PrismaService);
    await repo.listAll('f1');
    expect(prisma.crop.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId: 'f1' },
      select: expect.objectContaining({ active: true, notes: true, _count: { select: { harvests: true, sales: true, plantings: true, trees: true, zones: true } } }),
    }));
    await repo.find('f1', 5n);
    expect(prisma.crop.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5n, farmId: 'f1' }, select: expect.objectContaining({ notes: true }) }));
    await repo.add('f1', { name: 'Kiwi', localName: null });
    expect(prisma.crop.create).toHaveBeenCalledWith(expect.objectContaining({ data: { farmId: 'f1', name: 'Kiwi', localName: null } }));
    await repo.update(5n, { name: 'Lady Finger' }, 'Okra');
    expect(prisma.crop.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 5n },
      data: {
        name: 'Lady Finger',
        aliases: { connectOrCreate: { where: { cropId_alias: { cropId: 5n, alias: 'Okra' } }, create: { alias: 'Okra' } } },
      },
    }));
    await repo.update(5n, { active: false });
    expect(prisma.crop.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { active: false } }));
    await repo.delete(5n);
    expect(prisma.crop.delete).toHaveBeenCalledWith({ where: { id: 5n } });
  });
});

describe('CropsController', () => {
  const member: FarmContext = { farmId: 'f1', role: 'owner', permissions: [], principal: { kind: 'member', userId: 'u1' } };
  const worker: FarmContext = { farmId: 'f1', role: 'worker', permissions: [], principal: { kind: 'worker', workerId: 'w1', name: 'R' } };

  it('routes to the service; only members get the full list', async () => {
    const svc = { list: vi.fn(), listAll: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() };
    const ctl = new CropsController(svc as unknown as CropsService);
    ctl.list(member, {});
    expect(svc.list).toHaveBeenCalledWith('f1');
    ctl.list(member, { all: true });
    expect(svc.listAll).toHaveBeenCalledWith('f1');
    ctl.list(worker, { all: true });
    expect(svc.list).toHaveBeenCalledTimes(2);
    ctl.create(member, { name: 'Kiwi' });
    expect(svc.create).toHaveBeenCalledWith(member, { name: 'Kiwi' });
    ctl.update(member, '5', { active: false });
    expect(svc.update).toHaveBeenCalledWith(member, '5', { active: false });
    ctl.remove(member, '5');
    expect(svc.remove).toHaveBeenCalledWith('f1', '5');
  });
});

describe('crop DTOs', () => {
  it('validates names, Hindi names, categories and the active flag', async () => {
    expect((await check(CreateCropDto, { name: 'Kiwi', localName: 'कीवी', category: 'FRUIT' })).errors).toHaveLength(0);
    expect((await check(CreateCropDto, { name: '', category: 'CAR' })).properties.sort()).toEqual(['category', 'name']);
    expect((await check(CreateCropDto, { name: 'x'.repeat(81) })).properties).toEqual(['name']);
    expect((await check(CreateCropDto, { name: 'Kiwi', shelfLifeDays: 0, description: 'x'.repeat(301) })).properties.sort()).toEqual(['description', 'shelfLifeDays']);
    expect((await check(UpdateCropDto, { shelfLifeDays: null, stockOverride: null })).errors).toHaveLength(0);
    expect((await check(UpdateCropDto, { shelfLifeDays: 366, stockOverride: 'MAYBE' })).properties.sort()).toEqual(['shelfLifeDays', 'stockOverride']);
    expect((await check(UpdateCropDto, {})).errors).toHaveLength(0);
    expect((await check(UpdateCropDto, { name: '' })).properties).toEqual(['name']);
    expect((await check(UpdateCropDto, { active: 'no' })).properties).toEqual(['active']);
    expect((await check(UpdateCropDto, { localName: '', active: false, category: 'HERB' })).errors).toHaveLength(0);
    expect((await check(CreateCropDto, { name: 'Kiwi', notes: 'Hayward' })).errors).toHaveLength(0);
    expect((await check(CreateCropDto, { name: 'Kiwi', notes: 'x'.repeat(2001) })).properties).toEqual(['notes']);
    expect((await check(UpdateCropDto, { notes: '' })).errors).toHaveLength(0);
    expect((await check(UpdateCropDto, { notes: 5 })).properties).toEqual(['notes']);
  });

  it('reads ?all=true', async () => {
    expect((await check(CropQueryDto, { all: 'true' })).instance.all).toBe(true);
    expect((await check(CropQueryDto, { all: true })).instance.all).toBe(true);
    expect((await check(CropQueryDto, { all: 'yes' })).instance.all).toBe(false);
  });
});
