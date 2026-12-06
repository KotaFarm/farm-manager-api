import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { PlantingsService, toCheckView, toPlantingView, toTreeView } from '../../../src/modules/plantings/plantings.service';
import {
  PlantingsRepository,
  type PlantingRecord,
  type TreeCheckRecord,
  type TreeRecord,
} from '../../../src/modules/plantings/plantings.repository';
import { PlantingsController, TreesController } from '../../../src/modules/plantings/plantings.controller';
import {
  CreatePlantingDto,
  CreateTreeCheckDto,
  CreateTreeDto,
  PlantingQueryDto,
  TreeQueryDto,
  UpdatePlantingDto,
  UpdateTreeDto,
} from '../../../src/modules/plantings/dto/planting.dto';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const ownerCtx: FarmContext = { farmId: 'f1', role: 'admin', permissions: [], principal: { kind: 'member', userId: 'u1', email: 'o@x.y' } };
const workerCtx: FarmContext = { farmId: 'f1', role: 'worker', permissions: ['field:write', 'field:read'], principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' } };

const brinjal = { id: 2n, name: 'Brinjal', localName: 'बैंगन' };
const beds = { id: 10n, name: 'Vegetable Beds' };
const photo = { url: 'https://p/1.jpg', caption: null };

function planting(over: Partial<PlantingRecord> = {}): PlantingRecord {
  return {
    id: 1n, farmId: 'f1', cropId: 2n, zoneId: 10n, sowDate: new Date('2026-08-28T00:00:00Z'),
    method: 'TRANSPLANT', status: 'GROWING', seedKg: '0.02' as never, saplings: 35, notes: 'Brinjal planting',
    clientId: 'client-123', workerId: 'w1', createdBy: null, createdAt: new Date('2026-08-28T10:00:00Z'),
    updatedAt: new Date('2026-08-28T10:00:00Z'), crop: brinjal, zone: beds, worker: { id: 'w1', name: 'Ramesh' },
    enteredBy: null, editedBy: null, photos: [photo], ...over,
  } as PlantingRecord;
}

function tree(over: Partial<TreeRecord> = {}): TreeRecord {
  return {
    id: 7n, farmId: 'f1', tag: 'S-001', cropId: 30n, zoneId: 11n, taggedDate: new Date('2026-09-06T00:00:00Z'),
    health: 'HEALTHY', notes: null, clientId: null, createdBy: null, updatedBy: null, createdAt: new Date(), updatedAt: new Date(),
    enteredBy: null, editedBy: null,
    crop: { id: 30n, name: 'Sheesham', localName: null }, zone: { id: 11n, name: 'Native Forest' },
    checks: [{ checkDate: new Date('2026-10-30T00:00:00Z') }], ...over,
  } as TreeRecord;
}

function treeCheck(over: Partial<TreeCheckRecord> = {}): TreeCheckRecord {
  return {
    id: 3n, farmId: 'f1', treeId: 7n, checkDate: new Date('2026-09-06T00:00:00Z'), notes: 'New leaves',
    clientId: 'check-123', workerId: null, createdBy: 'u1', createdAt: new Date(), worker: null,
    enteredBy: { id: 'u1', fullName: null, email: 'o@x.y' }, photos: [photo], ...over,
  } as TreeCheckRecord;
}

function makeService() {
  const repo = {
    findCrop: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 2n })),
    findZone: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 10n })),
    createPlanting: vi.fn(async () => planting()),
    findPlantingByClientId: vi.fn(async (): Promise<PlantingRecord | null> => null),
    findPlanting: vi.fn(async (): Promise<{ id: bigint; _count: { photos: number } } | null> => ({ id: 1n, _count: { photos: 2 } })),
    updatePlanting: vi.fn(async () => planting()),
    deletePlanting: vi.fn(async () => ({})),
    listPlantings: vi.fn(async () => [planting()]),
    listTrees: vi.fn(async () => [tree()]),
    findTree: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 7n })),
    findTreeByTag: vi.fn(async (): Promise<{ id: bigint } | null> => null),
    findTreeByClientId: vi.fn(async (): Promise<TreeRecord | null> => null),
    listAllChecks: vi.fn(async () => [treeCheck()]),
    createTree: vi.fn(async () => tree()),
    updateTree: vi.fn(async () => tree()),
    listChecks: vi.fn(async () => [treeCheck()]),
    findCheckByClientId: vi.fn(async (): Promise<TreeCheckRecord | null> => null),
    createCheck: vi.fn(async () => treeCheck()),
  };
  return { repo, svc: new PlantingsService(repo as unknown as PlantingsRepository) };
}

const newPlanting = { sowDate: '2026-08-28', cropId: '2', zoneId: '10', method: 'TRANSPLANT' as const, saplings: 35 };

describe('plantings', () => {
  it('a worker records a planting, credited to them', async () => {
    const { svc, repo } = makeService();
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const v = await svc.createPlanting(workerCtx, { ...newPlanting, seedKg: 0.02, notes: ' ok ', clientId: 'client-123', photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg' }] });
    expect(repo.createPlanting).toHaveBeenCalledWith({
      farmId: 'f1', cropId: 2n, zoneId: 10n, sowDate: new Date('2026-08-28'), method: 'TRANSPLANT', seedKg: 0.02,
      saplings: 35, notes: 'ok', clientId: 'client-123', workerId: 'w1', createdBy: undefined, photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: 'SUPABASE', takenAt: null, latitude: null, longitude: null }],
    });
    expect(v).toMatchObject({ seedKg: 0.02, enteredByLabel: 'Ramesh', crop: brinjal, zone: beds });
  });

  it('a member records one without zone or photos', async () => {
    const { svc, repo } = makeService();
    await svc.createPlanting(ownerCtx, { sowDate: '2026-09-26', cropId: '6', notes: ' ' });
    expect(repo.findZone).not.toHaveBeenCalled();
    expect(repo.createPlanting).toHaveBeenCalledWith(expect.objectContaining({ zoneId: undefined, notes: undefined, workerId: undefined, createdBy: 'u1', photos: [] }));
  });

  it('returns the saved planting on retry, keeps the first of two copies', async () => {
    const { svc, repo } = makeService();
    repo.findPlantingByClientId.mockResolvedValueOnce(planting({ id: 9n }));
    expect((await svc.createPlanting(workerCtx, { ...newPlanting, clientId: 'client-123' })).id).toBe(9n);
    expect(repo.createPlanting).not.toHaveBeenCalled();
    repo.createPlanting.mockRejectedValueOnce({ code: 'P2002' });
    repo.findPlantingByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(planting({ id: 8n }));
    expect((await svc.createPlanting(workerCtx, { ...newPlanting, clientId: 'client-123' })).id).toBe(8n);
  });

  it("never replays another worker's planting to a worker", async () => {
    const { svc, repo } = makeService();
    repo.findPlantingByClientId.mockResolvedValueOnce(planting({ workerId: 'w2' }));
    await expect(svc.createPlanting(workerCtx, { ...newPlanting, clientId: 'client-123' })).rejects.toMatchObject({ response: { code: 'CLIENT_ID_TAKEN' } });
    expect(repo.createPlanting).not.toHaveBeenCalled();
  });

  it('rethrows other failures', async () => {
    const { svc, repo } = makeService();
    repo.createPlanting.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createPlanting(workerCtx, newPlanting)).rejects.toThrow('db');
    repo.createPlanting.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.createPlanting(workerCtx, newPlanting)).rejects.toEqual({ code: 'P2002' });
    repo.createPlanting.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.createPlanting(workerCtx, { ...newPlanting, clientId: 'client-123' })).rejects.toEqual({ code: 'P2002' });
  });

  it("refuses another farm's crop or zone", async () => {
    const { svc, repo } = makeService();
    repo.findCrop.mockResolvedValueOnce(null);
    await expect(svc.createPlanting(workerCtx, newPlanting)).rejects.toThrow(BadRequestException);
    repo.findZone.mockResolvedValueOnce(null);
    await expect(svc.createPlanting(workerCtx, newPlanting)).rejects.toThrow('Unknown zone');
  });

  it('lists: workers see their own, members filter', async () => {
    const { svc, repo } = makeService();
    await svc.listPlantings(workerCtx, {});
    expect(repo.listPlantings).toHaveBeenCalledWith(
      { farmId: 'f1', from: undefined, to: undefined, cropId: undefined, zoneId: undefined, status: undefined, workerId: 'w1', changedSince: undefined }, 50);
    await svc.listPlantings(ownerCtx, { from: '2026-08-01', to: '2026-09-30', cropId: '2', zoneId: '10', status: 'FINISHED', limit: 5 });
    expect(repo.listPlantings).toHaveBeenLastCalledWith(
      { farmId: 'f1', from: new Date('2026-08-01'), to: new Date('2026-09-30'), cropId: 2n, zoneId: 10n, status: 'FINISHED', workerId: undefined, changedSince: undefined }, 5);
    const since = new Date('2026-12-01');
    await svc.listPlantings(ownerCtx, {}, since);
    expect(repo.listPlantings).toHaveBeenLastCalledWith(expect.objectContaining({ changedSince: since }), 50);
  });

  it('owners fix a planting, null clears fields', async () => {
    const { svc, repo } = makeService();
    await svc.updatePlanting(ownerCtx, '1', { sowDate: '2026-08-29', cropId: '2', zoneId: '10', status: 'FINISHED', notes: ' done ' });
    expect(repo.updatePlanting).toHaveBeenCalledWith(1n, expect.objectContaining({ sowDate: new Date('2026-08-29'), cropId: 2n, zoneId: 10n, status: 'FINISHED', notes: 'done' }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { zoneId: null, method: null, seedKg: null, saplings: null, notes: null });
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, {
      sowDate: undefined, cropId: undefined, zoneId: null, method: null, status: undefined, seedKg: null, saplings: null, notes: null,
      updatedBy: 'u1', photos: [],
    }, undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', {});
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ zoneId: undefined, notes: undefined }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { saplings: 3 }, 2);
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ saplings: 3 }), 2, 'f1', 2);
    repo.updatePlanting.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'P2025' }));
    await expect(svc.updatePlanting(ownerCtx, '1', { saplings: 3 }, 2)).rejects.toMatchObject({ response: { code: 'EDIT_CONFLICT' } });
    repo.findPlanting.mockResolvedValueOnce(null);
    await expect(svc.updatePlanting(ownerCtx, '2', {})).rejects.toThrow(NotFoundException);
  });

  it('photos come with any change, captioned by it, and must be ours', async () => {
    const { svc, repo } = makeService();
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const url = 'https://s.co/storage/v1/object/public/farm-photos/f1/2.jpg';
    await svc.updatePlanting(ownerCtx, '1', { status: 'FINISHED', photos: [{ url }] });
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ updatedBy: 'u1', photos: [expect.objectContaining({ url, caption: 'Finished', source: 'SUPABASE' })] }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { stillGrowing: true, photos: [{ url }] });
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ updatedBy: undefined, photos: [expect.objectContaining({ caption: 'Still growing' })] }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { notes: 'x', photos: [{ url }, { url, caption: 'Leaves' }] });
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ photos: [expect.objectContaining({ caption: 'Update' }), expect.objectContaining({ caption: 'Leaves' })] }), undefined, 'f1', 2);
    await expect(svc.updatePlanting(ownerCtx, '1', { photos: [{ url: 'https://evil.example/x.jpg' }] })).rejects.toThrow(BadRequestException);
  });

  it('"Still growing" alone records the farm day without counting as an edit', async () => {
    const { svc, repo } = makeService();
    const now = new Date('2026-12-06T20:00:00Z');
    await svc.updatePlanting(ownerCtx, '1', { stillGrowing: true }, undefined, now);
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ growingCheckedOn: new Date('2026-12-07'), updatedBy: undefined }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { stillGrowing: true, notes: 'flowering' }, undefined, now);
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ growingCheckedOn: new Date('2026-12-07'), updatedBy: 'u1' }), undefined, 'f1', 2);
    await svc.updatePlanting(ownerCtx, '1', { stillGrowing: false });
    expect(repo.updatePlanting).toHaveBeenLastCalledWith(1n, expect.objectContaining({ growingCheckedOn: undefined, updatedBy: 'u1' }), undefined, 'f1', 2);
  });

  it('owners delete a planting of this farm only', async () => {
    const { svc, repo } = makeService();
    expect(await svc.removePlanting(ownerCtx, '1')).toBeUndefined();
    expect(repo.deletePlanting).toHaveBeenCalledWith('f1', 1n);
    repo.findPlanting.mockResolvedValueOnce(null);
    await expect(svc.removePlanting(ownerCtx, '2')).rejects.toThrow(NotFoundException);
  });

  it('shows who entered it and empty seed as null', () => {
    expect(toPlantingView(planting({ seedKg: null, worker: null, enteredBy: { id: 'u1', fullName: 'Gagan', email: 'g@x' } as never }))).toMatchObject({ seedKg: null, enteredByLabel: 'Gagan' });
    expect(toPlantingView(planting({ worker: null, enteredBy: { id: 'u1', fullName: null, email: 'g@x' } as never })).enteredByLabel).toBe('g@x');
    expect(toPlantingView(planting({ worker: null, enteredBy: null })).enteredByLabel).toBe('Unknown');
    expect(toPlantingView(planting()).editedByLabel).toBeNull();
    expect(toPlantingView(planting({ editedBy: { fullName: 'Asha', email: null } } as never)).editedByLabel).toBe('Asha');
  });
});

describe('trees', () => {
  it('lists trees with their last check', async () => {
    const { svc, repo } = makeService();
    expect((await svc.listTrees(ownerCtx, {}))[0]).toMatchObject({ tag: 'S-001', lastCheckDate: new Date('2026-10-30T00:00:00Z') });
    expect(repo.listTrees).toHaveBeenCalledWith('f1', undefined, undefined, undefined);
    await svc.listTrees(workerCtx, { cropId: '30', zoneId: '11' });
    expect(repo.listTrees).toHaveBeenLastCalledWith('f1', 30n, 11n, undefined);
    const since = new Date('2026-12-01');
    await svc.listTrees(ownerCtx, {}, since);
    expect(repo.listTrees).toHaveBeenLastCalledWith('f1', undefined, undefined, since);
    expect(toTreeView(tree({ checks: [] })).lastCheckDate).toBeNull();
  });

  it('tags a tree; the tag must be free', async () => {
    const { svc, repo } = makeService();
    await svc.createTree(ownerCtx, { tag: ' S-048 ', cropId: '30', zoneId: '11', taggedDate: '2026-09-06', health: 'HEALTHY', notes: ' x ' });
    expect(repo.createTree).toHaveBeenCalledWith('f1', {
      tag: 'S-048', cropId: 30n, zoneId: 11n, taggedDate: new Date('2026-09-06'), health: 'HEALTHY', notes: 'x', clientId: undefined, createdBy: 'u1',
    });
    await svc.createTree(workerCtx, { tag: 'S-049', cropId: '30' });
    expect(repo.createTree).toHaveBeenLastCalledWith('f1', {
      tag: 'S-049', cropId: 30n, zoneId: undefined, taggedDate: undefined, health: undefined, notes: undefined, clientId: undefined, createdBy: undefined,
    });
    expect(repo.findTreeByClientId).not.toHaveBeenCalled();
    repo.findTreeByTag.mockResolvedValueOnce({ id: 1n });
    await expect(svc.createTree(ownerCtx, { tag: 'S-001', cropId: '30' })).rejects.toThrow(ConflictException);
  });

  it('a retried tree (same clientId) returns the saved one, even when its tag now looks taken', async () => {
    const { svc, repo } = makeService();
    repo.findTreeByClientId.mockResolvedValueOnce(tree({ clientId: 'tree-client-1' }));
    repo.findTreeByTag.mockResolvedValueOnce({ id: 7n });
    expect(await svc.createTree(ownerCtx, { tag: 'S-001', cropId: '30', clientId: 'tree-client-1' })).toMatchObject({ id: 7n, clientId: 'tree-client-1' });
    expect(repo.createTree).not.toHaveBeenCalled();
    // Two copies at once: keep the first, rethrow anything else.
    repo.createTree.mockRejectedValueOnce({ code: 'P2002' });
    repo.findTreeByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(tree());
    expect(await svc.createTree(ownerCtx, { tag: 'S-050', cropId: '30', clientId: 'tree-client-2' })).toMatchObject({ id: 7n });
    repo.createTree.mockRejectedValueOnce({ code: 'P2002' });
    repo.findTreeByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await expect(svc.createTree(ownerCtx, { tag: 'S-050', cropId: '30', clientId: 'tree-client-2' })).rejects.toEqual({ code: 'P2002' });
    repo.createTree.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createTree(ownerCtx, { tag: 'S-051', cropId: '30' })).rejects.toThrow('db');
  });

  it('shows who tagged a tree and who last edited it', () => {
    expect(toTreeView(tree())).toMatchObject({ enteredByLabel: null, editedByLabel: null });
    expect(toTreeView(tree({ enteredBy: { fullName: 'Gagan', email: null }, editedBy: { fullName: null, email: 'm@x' } } as never)))
      .toMatchObject({ enteredByLabel: 'Gagan', editedByLabel: 'm@x' });
  });

  it('updates a tree, allowing its own tag and null clears', async () => {
    const { svc, repo } = makeService();
    repo.findTreeByTag.mockResolvedValueOnce({ id: 7n });
    await svc.updateTree(ownerCtx, '7', { tag: ' S-001 ', cropId: '30', zoneId: '11', taggedDate: '2026-09-07', health: 'UNHEALTHY', notes: ' y ' });
    expect(repo.updateTree).toHaveBeenCalledWith(7n, { tag: 'S-001', cropId: 30n, zoneId: 11n, taggedDate: new Date('2026-09-07'), health: 'UNHEALTHY', notes: 'y', updatedBy: 'u1' }, undefined);
    await svc.updateTree(ownerCtx, '7', { zoneId: null, taggedDate: null, health: null, notes: null });
    expect(repo.findTreeByTag).toHaveBeenCalledTimes(1);
    expect(repo.updateTree).toHaveBeenLastCalledWith(7n, { tag: undefined, cropId: undefined, zoneId: null, taggedDate: null, health: null, notes: null, updatedBy: 'u1' }, undefined);
    await svc.updateTree(ownerCtx, '7', {});
    expect(repo.updateTree).toHaveBeenLastCalledWith(7n, { tag: undefined, cropId: undefined, zoneId: undefined, taggedDate: undefined, health: undefined, notes: undefined, updatedBy: 'u1' }, undefined);
    await svc.updateTree(ownerCtx, '7', { health: 'DEAD' }, 4);
    expect(repo.updateTree).toHaveBeenLastCalledWith(7n, expect.objectContaining({ health: 'DEAD' }), 4);
  });

  it("refuses a missing tree or another tree's tag", async () => {
    const { svc, repo } = makeService();
    repo.findTree.mockResolvedValueOnce(null);
    await expect(svc.updateTree(ownerCtx, '8', {})).rejects.toThrow(NotFoundException);
    repo.findTreeByTag.mockResolvedValueOnce({ id: 99n });
    await expect(svc.updateTree(ownerCtx, '7', { tag: 'S-002' })).rejects.toThrow('already used');
  });
});

describe('tree checks', () => {
  it('lists every check on the farm for the offline copy', async () => {
    const { svc, repo } = makeService();
    expect((await svc.listAllChecks(ownerCtx, 50))[0]).toMatchObject({ treeId: 7n, notes: 'New leaves' });
    expect(repo.listAllChecks).toHaveBeenCalledWith('f1', 50, undefined, undefined);
    const since = new Date('2026-12-01');
    await svc.listAllChecks(ownerCtx, 50, since);
    expect(repo.listAllChecks).toHaveBeenLastCalledWith('f1', 50, since, undefined);
    // Workers only ever see their own entries.
    await svc.listAllChecks(workerCtx, 50);
    expect(repo.listAllChecks).toHaveBeenLastCalledWith('f1', 50, undefined, 'w1');
  });

  it('lists checks of a tree of this farm', async () => {
    const { svc, repo } = makeService();
    expect((await svc.listChecks(ownerCtx, '7'))[0]).toMatchObject({ notes: 'New leaves', enteredByLabel: 'o@x.y' });
    expect(repo.listChecks).toHaveBeenCalledWith('f1', 7n, undefined);
    await svc.listChecks(workerCtx, '7');
    expect(repo.listChecks).toHaveBeenLastCalledWith('f1', 7n, 'w1');
    repo.findTree.mockResolvedValueOnce(null);
    await expect(svc.listChecks(ownerCtx, '8')).rejects.toThrow(NotFoundException);
  });

  it('records a check with photos and health', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const { svc, repo } = makeService();
    await svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06', health: 'UNHEALTHY', notes: ' dry ', clientId: 'check-123', photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', caption: 'Full' }] });
    expect(repo.createCheck).toHaveBeenCalledWith(
      { farmId: 'f1', treeId: 7n, checkDate: new Date('2026-09-06'), notes: 'dry', clientId: 'check-123', workerId: 'w1', createdBy: undefined, photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', caption: 'Full', source: 'SUPABASE', takenAt: null, latitude: null, longitude: null }] },
      'UNHEALTHY',
    );
    await svc.createCheck(ownerCtx, '7', { checkDate: '2026-09-06', notes: ' ' });
    expect(repo.findCheckByClientId).toHaveBeenCalledTimes(1);
    expect(repo.createCheck).toHaveBeenLastCalledWith(expect.objectContaining({ notes: undefined, photos: [], createdBy: 'u1' }), undefined);
  });

  it('returns the saved check on retry and handles copies and missing trees', async () => {
    const { svc, repo } = makeService();
    repo.findCheckByClientId.mockResolvedValueOnce(treeCheck({ id: 4n, workerId: 'w1' }));
    expect((await svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06', clientId: 'check-123' })).id).toBe(4n);
    // Someone else's check is never handed to a worker.
    repo.findCheckByClientId.mockResolvedValueOnce(treeCheck({ id: 4n }));
    await expect(svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06', clientId: 'check-123' })).rejects.toMatchObject({ response: { code: 'CLIENT_ID_TAKEN' } });
    repo.findTree.mockResolvedValueOnce(null);
    await expect(svc.createCheck(workerCtx, '8', { checkDate: '2026-09-06' })).rejects.toThrow(NotFoundException);
    repo.createCheck.mockRejectedValueOnce({ code: 'P2002' });
    repo.findCheckByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(treeCheck({ id: 5n, workerId: 'w1' }));
    expect((await svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06', clientId: 'check-123' })).id).toBe(5n);
    repo.createCheck.mockRejectedValueOnce({ code: 'P2002' });
    repo.findCheckByClientId.mockResolvedValue(null);
    await expect(svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06', clientId: 'check-123' })).rejects.toEqual({ code: 'P2002' });
    repo.createCheck.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createCheck(workerCtx, '7', { checkDate: '2026-09-06' })).rejects.toThrow('db');
  });

  it('shows the worker who checked', () => {
    expect(toCheckView(treeCheck({ worker: { id: 'w1', name: 'Ramesh' } as never })).enteredByLabel).toBe('Ramesh');
  });
});

describe('PlantingsRepository', () => {
  it('scopes queries to the farm and stores photos with the farm', async () => {
    const prisma = mockPrisma();
    const repo = new PlantingsRepository(prisma as unknown as PrismaService);
    await repo.findCrop('f1', 2n);
    expect(prisma.crop.findFirst).toHaveBeenCalledWith({ where: { id: 2n, farmId: 'f1' }, select: { id: true } });
    await repo.findZone('f1', 10n);
    expect(prisma.zone.findFirst).toHaveBeenCalledWith({ where: { id: 10n, farmId: 'f1' }, select: { id: true } });

    await repo.createPlanting({ farmId: 'f1', cropId: 2n, sowDate: new Date(0), photos: [{ url: 'u1' }, { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c' }] });
    expect(prisma.planting.create).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        farmId: 'f1', cropId: 2n, sowDate: new Date(0),
        photos: { create: [
          { farmId: 'f1', url: 'u1', source: 'EXTERNAL', caption: undefined, sortOrder: 0, takenAt: null, latitude: null, longitude: null },
          { farmId: 'f1', url: 'u2', source: 'SUPABASE', caption: 'c', sortOrder: 1, takenAt: null, latitude: null, longitude: null },
        ] },
      },
    }));
    await repo.findPlantingByClientId('f1', 'c');
    expect(prisma.planting.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'c' } } }));
    await repo.findPlanting('f1', 1n);
    expect(prisma.planting.findFirst).toHaveBeenCalledWith({ where: { id: 1n, farmId: 'f1' }, select: { id: true, _count: { select: { photos: true } } } });
    await repo.updatePlanting(1n, { status: 'FINISHED' });
    expect(prisma.planting.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1n }, data: { status: 'FINISHED', version: { increment: 1 } } }));
    await repo.updatePlanting(1n, { status: 'FINISHED', photos: [{ url: 'u3', caption: 'Finished' }] }, undefined, 'f1', 2);
    expect(prisma.planting.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { status: 'FINISHED', version: { increment: 1 }, photos: { create: [{ farmId: 'f1', url: 'u3', source: 'EXTERNAL', caption: 'Finished', sortOrder: 2, takenAt: null, latitude: null, longitude: null }] } },
    }));
    await repo.updatePlanting(1n, { status: 'FINISHED', photos: [] });
    expect(prisma.planting.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: 'FINISHED', version: { increment: 1 } } }));
    await repo.updatePlanting(1n, { status: 'FINISHED' }, 2);
    expect(prisma.planting.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 1n, version: 2 } }));
    await repo.deletePlanting('f1', 1n);
    expect(prisma.planting.delete).toHaveBeenCalledWith({ where: { id: 1n } });
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'planting', recordId: 1n } });
    await repo.listPlantings({ farmId: 'f1' }, 10);
    expect(prisma.planting.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', cropId: undefined, zoneId: undefined, status: undefined, workerId: undefined, sowDate: undefined }, take: 10,
    }));
    await repo.listPlantings({ farmId: 'f1', to: new Date(5) }, 10);
    expect(prisma.planting.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ sowDate: { gte: undefined, lte: new Date(5) } }) }));
    const since = new Date('2026-12-01');
    await repo.listPlantings({ farmId: 'f1', changedSince: since }, 10);
    expect(prisma.planting.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ updatedAt: { gt: since } }) }));
    await repo.listTrees('f1', undefined, undefined, since);
    expect(prisma.tree.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({
      OR: [{ updatedAt: { gt: since } }, { checks: { some: { createdAt: { gt: since } } } }],
    }) }));
    await repo.listAllChecks('f1', 100, since);
    expect(prisma.treeCheck.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', createdAt: { gt: since } } }));

    await repo.listTrees('f1', 30n);
    expect(prisma.tree.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1', cropId: 30n, zoneId: undefined } }));
    await repo.findTree('f1', 7n);
    expect(prisma.tree.findFirst).toHaveBeenCalledWith({ where: { id: 7n, farmId: 'f1' }, select: { id: true } });
    await repo.findTreeByTag('f1', 'S-001');
    expect(prisma.tree.findUnique).toHaveBeenCalledWith({ where: { farmId_tag: { farmId: 'f1', tag: 'S-001' } }, select: { id: true } });
    await repo.createTree('f1', { tag: 'S-1', cropId: 30n });
    expect(prisma.tree.create).toHaveBeenCalledWith(expect.objectContaining({ data: { farmId: 'f1', tag: 'S-1', cropId: 30n } }));
    await repo.updateTree(7n, { health: 'DEAD' });
    expect(prisma.tree.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7n }, data: { health: 'DEAD', version: { increment: 1 } } }));
    await repo.updateTree(7n, { health: 'DEAD' }, 3);
    expect(prisma.tree.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 7n, version: 3 } }));

    await repo.listChecks('f1', 7n);
    expect(prisma.treeCheck.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1', treeId: 7n } }));
    await repo.findTreeByClientId('f1', 'tc');
    expect(prisma.tree.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'tc' } } }));
    await repo.listAllChecks('f1', 100);
    expect(prisma.treeCheck.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1' }, take: 100 }));
    await repo.findCheckByClientId('f1', 'c');
    expect(prisma.treeCheck.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'c' } } }));
  });

  it('saves a check alone, or with the tree health in one transaction', async () => {
    const prisma = mockPrisma();
    const repo = new PlantingsRepository(prisma as unknown as PrismaService);
    prisma.treeCheck.create.mockReturnValue('create-op');
    prisma.tree.update.mockReturnValue('update-op');
    prisma.$transaction.mockResolvedValue(['check', 'tree']);
    const input = { farmId: 'f1', treeId: 7n, checkDate: new Date(0), photos: [{ url: 'u', caption: 'Full' }] };
    expect(await repo.createCheck(input)).toBe('create-op');
    expect(prisma.treeCheck.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { farmId: 'f1', treeId: 7n, checkDate: new Date(0), photos: { create: [{ farmId: 'f1', url: 'u', source: 'EXTERNAL', caption: 'Full', sortOrder: 0, takenAt: null, latitude: null, longitude: null }] } },
    }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(await repo.createCheck(input, 'UNHEALTHY')).toBe('check');
    expect(prisma.tree.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { health: 'UNHEALTHY', version: { increment: 1 } } });
    expect(prisma.$transaction).toHaveBeenCalledWith(['create-op', 'update-op']);
  });
});

describe('plantings controllers', () => {
  it('delegate to the service', async () => {
    const s = {
      createPlanting: vi.fn(async () => 'cp'), listPlantings: vi.fn(async () => 'lp'), updatePlanting: vi.fn(async () => 'up'),
      removePlanting: vi.fn(async () => 'rp'), listTrees: vi.fn(async () => 'lt'), createTree: vi.fn(async () => 'ct'),
      updateTree: vi.fn(async () => 'ut'), listChecks: vi.fn(async () => 'lc'), createCheck: vi.fn(async () => 'cc'),
    };
    const svc = s as unknown as PlantingsService;
    const p = new PlantingsController(svc);
    expect(await p.create(workerCtx, newPlanting)).toBe('cp');
    expect(await p.list(workerCtx, {})).toBe('lp');
    expect(await p.update(ownerCtx, '1', {})).toBe('up');
    await p.update(ownerCtx, '1', {}, '"2"');
    expect(s.updatePlanting).toHaveBeenLastCalledWith(ownerCtx, '1', {}, 2);
    expect(await p.remove(ownerCtx, '1')).toBe('rp');
    const t = new TreesController(svc);
    expect(await t.list(workerCtx, {})).toBe('lt');
    expect(await t.create(ownerCtx, { tag: 'S-1', cropId: '30' })).toBe('ct');
    expect(await t.update(ownerCtx, '7', {})).toBe('ut');
    await t.update(ownerCtx, '7', {}, '5');
    expect(s.updateTree).toHaveBeenLastCalledWith(ownerCtx, '7', {}, 5);
    expect(await t.checks(workerCtx, '7')).toBe('lc');
    expect(await t.addCheck(workerCtx, '7', { checkDate: '2026-09-06' })).toBe('cc');
    expect(s.createCheck).toHaveBeenCalledWith(workerCtx, '7', { checkDate: '2026-09-06' });
  });
});

describe('plantings validation', () => {
  it('accepts a planting and rejects bad input', async () => {
    const ok = await check(CreatePlantingDto, { sowDate: '2026-09-26', cropId: 6, zoneId: 10, method: 'OWN_SEED', seedKg: 0.025, saplings: 30, clientId: 'abcd-1234', photos: [{ url: 'https://p/x.jpg', source: 'SUPABASE' }] });
    expect(ok.errors).toHaveLength(0);
    expect(ok.instance.cropId).toBe('6');
    const bad = await check(CreatePlantingDto, { sowDate: 'x', cropId: 'a', zoneId: 'b', method: 'SEED', seedKg: 0.0001, saplings: 1.5, clientId: 'a:b' });
    expect(bad.properties.sort()).toEqual(['clientId', 'cropId', 'method', 'saplings', 'seedKg', 'sowDate', 'zoneId']);
  });

  it('allows nulls on update and checks queries', async () => {
    expect((await check(UpdatePlantingDto, { zoneId: null, method: null, status: null, seedKg: null, saplings: null, notes: null })).errors).toHaveLength(0);
    expect((await check(UpdatePlantingDto, { status: 'DONE', cropId: 'x', stillGrowing: 'yes' })).properties.sort()).toEqual(['cropId', 'status', 'stillGrowing']);
    expect((await check(PlantingQueryDto, { limit: '5', status: 'GROWING' })).instance.limit).toBe(5);
    expect((await check(PlantingQueryDto, { status: 'x', zoneId: 'y' })).properties.sort()).toEqual(['status', 'zoneId']);
  });

  it('checks trees and tree checks', async () => {
    expect((await check(CreateTreeDto, { tag: 'S-001', cropId: 30, zoneId: 11, taggedDate: '2026-09-06', health: 'HEALTHY' })).errors).toHaveLength(0);
    expect((await check(CreateTreeDto, { tag: '', cropId: 'x', health: 'OK' })).properties.sort()).toEqual(['cropId', 'health', 'tag']);
    expect((await check(UpdateTreeDto, { zoneId: null, taggedDate: null, health: null, notes: null })).errors).toHaveLength(0);
    expect((await check(UpdateTreeDto, { tag: '', health: 'x' })).properties.sort()).toEqual(['health', 'tag']);
    expect((await check(TreeQueryDto, { cropId: 'x' })).properties).toEqual(['cropId']);
    expect((await check(CreateTreeCheckDto, { checkDate: '2026-09-06', health: 'UNHEALTHY', photos: [{ url: 'https://p/f.jpg', caption: 'Full' }] })).errors).toHaveLength(0);
    expect((await check(CreateTreeCheckDto, { checkDate: 'x', photos: [{ url: 'not a url' }] })).properties.sort()).toEqual(['checkDate', 'photos']);
  });
});
