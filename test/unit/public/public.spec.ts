import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { HarvestQuality } from '@prisma/client';
import { PublicService, publicFarms, toPublicHarvest, toPublicTree } from '../../../src/modules/public/public.service';
import { PublicRepository, type PublicHarvestRow, type PublicTreeRow } from '../../../src/modules/public/public.repository';
import { PUBLIC_CACHE, PublicController } from '../../../src/modules/public/public.controller';
import {
  PublicHarvestListQueryDto,
  PublicHarvestSummaryQueryDto,
} from '../../../src/modules/public/dto/public.dto';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { Prisma } from '@prisma/client';
import { encodeCursor } from '../../../src/common/utils/query.dto';
import { check } from '../../helpers/validate';

const farm = { id: 'f1', slug: 'kovana', name: 'Kovana Natural Farm', timezone: 'Asia/Kolkata' };
const okra = { id: 17n, name: 'Okra', category: 'VEGETABLE' };

function row(id: bigint, date: string, kg = 1): PublicHarvestRow {
  return {
    id,
    harvestDate: new Date(date),
    weightKg: kg as unknown as PublicHarvestRow['weightKg'],
    quality: HarvestQuality.HIGH,
    crop: okra as PublicHarvestRow['crop'],
    photos: [{ url: 'https://p/1.jpg', caption: null }],
  };
}

function makeService() {
  const repo = {
    findFarm: vi.fn(async (): Promise<typeof farm | null> => farm),
    firstHarvest: vi.fn(async (): Promise<{ harvestDate: Date } | null> => ({ harvestDate: new Date('2026-02-03') })),
    listHarvests: vi.fn(async (): Promise<PublicHarvestRow[]> => []),
    harvestGroups: vi.fn(async (): Promise<{ key: string; label: string; weightKg: number; count: number }[]> => []),
    cropBaselines: vi.fn(async (): Promise<{ id: bigint; name: string; baselineKg: unknown }[]> => []),
    listCrops: vi.fn(async () => [{ id: 17n, name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE' }]),
    saleableCrops: vi.fn(async (): Promise<unknown[]> => []),
    stockWindows: vi.fn(async (): Promise<unknown[]> => []),
    listTrees: vi.fn(async (): Promise<PublicTreeRow[]> => []),
  };
  return { svc: new PublicService(repo as unknown as PublicRepository), repo };
}

describe('which farms are public', () => {
  it('defaults to Kovana; PUBLIC_FARMS wins over the old PUBLIC_HARVEST_FARMS', () => {
    expect(publicFarms({})).toEqual(['kovana']);
    expect(publicFarms({ PUBLIC_HARVEST_FARMS: 'a' })).toEqual(['a']);
    expect(publicFarms({ PUBLIC_FARMS: ' kovana , other ,', PUBLIC_HARVEST_FARMS: 'a' })).toEqual(['kovana', 'other']);
  });

  it('other farms answer "not found" without a database lookup', async () => {
    const s = makeService();
    await expect(s.svc.farm('other')).rejects.toBeInstanceOf(NotFoundException);
    expect(s.repo.findFarm).not.toHaveBeenCalled();
    s.repo.findFarm.mockResolvedValueOnce(null); // listed, but inactive or gone
    await expect(s.svc.crops('kovana')).rejects.toBeInstanceOf(NotFoundException);
    vi.stubEnv('PUBLIC_FARMS', 'other');
    await s.svc.farm('other');
    expect(s.repo.findFarm).toHaveBeenLastCalledWith('other');
  });
});

describe('PublicService', () => {
  let s: ReturnType<typeof makeService>;
  beforeEach(() => {
    s = makeService();
  });

  it('describes the farm and since when it logs harvests', async () => {
    expect(await s.svc.farm('kovana')).toEqual({
      slug: 'kovana', name: 'Kovana Natural Farm', timezone: 'Asia/Kolkata', trackingSince: '2026-02-03',
    });
    s.repo.firstHarvest.mockResolvedValueOnce(null);
    expect((await s.svc.farm('kovana')).trackingSince).toBeNull();
  });

  it('pages harvests newest first with a cursor', async () => {
    s.repo.listHarvests.mockResolvedValueOnce([row(9n, '2026-11-30'), row(8n, '2026-11-29'), row(7n, '2026-11-28')]);
    const page = await s.svc.harvests('kovana', { limit: 2, from: '2026-11-01', to: '2026-11-30' });
    expect(s.repo.listHarvests).toHaveBeenCalledWith(
      { farmId: 'f1', from: new Date('2026-11-01'), to: new Date('2026-11-30') }, 3, undefined,
    );
    expect(page.data.map((h) => h.id)).toEqual([9n, 8n]);
    // Opaque (date, id) keyset: a deleted harvest can't end the walk early.
    expect(page.nextCursor).toBe(encodeCursor(new Date('2026-11-29'), 8n));

    s.repo.listHarvests.mockResolvedValueOnce([row(7n, '2026-11-28')]);
    const last = await s.svc.harvests('kovana', { cursor: page.nextCursor! });
    expect(s.repo.listHarvests).toHaveBeenLastCalledWith(
      { farmId: 'f1', from: undefined, to: undefined }, 51, { date: new Date('2026-11-29'), id: 8n },
    );
    expect(last.nextCursor).toBeNull();

    // The old cursor (a bare harvest id) still works for sites that kept one.
    await s.svc.harvests('kovana', { cursor: '8' });
    expect(s.repo.listHarvests).toHaveBeenLastCalledWith({ farmId: 'f1', from: undefined, to: undefined }, 51, 8n);
    await expect(s.svc.harvests('kovana', { cursor: 'nonsense' })).rejects.toThrow('cursor is not valid');
  });

  it('shows a harvest with display fields only', () => {
    const view = toPublicHarvest(row(5n, '2026-11-30T00:00:00Z', 2.5));
    expect(view).toEqual({
      id: 5n, date: '2026-11-30', crop: okra, weightKg: 2.5, grade: 'HIGH', photos: [{ url: 'https://p/1.jpg', caption: null }],
    });
    expect(view).not.toHaveProperty('notes');
  });

  it('all-time totals by crop include the pre-tracking baseline', async () => {
    s.repo.harvestGroups.mockResolvedValueOnce([
      { key: '17', label: 'Okra', weightKg: 3.3000000000000003, count: 2 },
      { key: '3', label: 'Beans', weightKg: 0.5, count: 1 },
    ]);
    s.repo.cropBaselines.mockResolvedValueOnce([
      { id: 17n, name: 'Okra', baselineKg: '10' },
      { id: 4n, name: 'Garlic', baselineKg: '0.5' },
    ]);
    const out = await s.svc.harvestSummary('kovana', {});
    expect(out).toEqual({
      groupBy: 'crop', from: null, to: null,
      totals: { weightKg: 14.3, count: 3, baselineKg: 10.5 },
      groups: [
        { key: '17', label: 'Okra', weightKg: 13.3, count: 2 },
        { key: '3', label: 'Beans', weightKg: 0.5, count: 1 },
        { key: '4', label: 'Garlic', weightKg: 0.5, count: 0 },
      ],
    });
    expect(s.repo.harvestGroups).toHaveBeenCalledWith({ farmId: 'f1', from: undefined, to: undefined }, 'crop');
  });

  it('by month: baseline only in the total; dated periods never include it', async () => {
    const rows = [
      { key: '2026-04', label: '2026-04', weightKg: 1, count: 1 },
      { key: '2026-03', label: '2026-03', weightKg: 2, count: 1 },
    ];
    s.repo.harvestGroups.mockResolvedValueOnce(rows);
    s.repo.cropBaselines.mockResolvedValueOnce([{ id: 17n, name: 'Okra', baselineKg: '10' }]);
    const all = await s.svc.harvestSummary('kovana', { groupBy: 'month', to: '2026-04-30' });
    expect(all.totals).toEqual({ weightKg: 13, count: 2, baselineKg: 10 });
    expect(all.groups).toEqual([
      { key: '2026-03', label: '2026-03', weightKg: 2, count: 1 },
      { key: '2026-04', label: '2026-04', weightKg: 1, count: 1 },
    ]);

    expect(s.repo.harvestGroups).toHaveBeenLastCalledWith(expect.anything(), 'month');
    s.repo.harvestGroups.mockResolvedValueOnce(rows);
    const dated = await s.svc.harvestSummary('kovana', { from: '2026-03-01' });
    expect(s.repo.cropBaselines).toHaveBeenCalledTimes(1);
    expect(dated.totals).toEqual({ weightKg: 3, count: 2, baselineKg: 0 });
    expect(dated.from).toBe('2026-03-01');
  });

  it('lists crops', async () => {
    expect(await s.svc.crops('kovana')).toEqual({ data: [{ id: 17n, name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE' }] });
    expect(s.repo.listCrops).toHaveBeenCalledWith('f1');
  });
});

describe('public availability', () => {
  const crop = (id: bigint, name: string, extra: Record<string, unknown> = {}) => ({
    id, name, localName: null, category: 'VEGETABLE', description: null, shelfLifeDays: null, stockOverride: null, ...extra,
  });

  it('gives each crop a status from its own window, never kilograms', async () => {
    const s = makeService();
    s.repo.saleableCrops.mockResolvedValueOnce([
      crop(17n, 'Okra', { description: 'Tender pods' }),
      crop(2n, 'Palak', { shelfLifeDays: 2 }),
      crop(9n, 'Garlic', { stockOverride: 'AVAILABLE' }),
      crop(4n, 'Beans'),
    ]);
    s.repo.stockWindows.mockResolvedValueOnce([
      { id: '17', harvestedKg: 10, soldKg: 2, lastHarvest: new Date('2026-12-04'), photoUrl: 'https://p/okra.jpg' },
      { id: '2', harvestedKg: 1, soldKg: 0.5, lastHarvest: new Date('2026-12-05'), photoUrl: null },
      { id: '9', harvestedKg: 0, soldKg: 0, lastHarvest: null, photoUrl: null },
    ]);
    const out = await s.svc.availability('kovana', new Date('2026-12-05T20:00:00Z'));
    expect(s.repo.stockWindows).toHaveBeenCalledWith(
      [{ id: 17n, days: 5 }, { id: 2n, days: 2 }, { id: 9n, days: 30 }, { id: 4n, days: 5 }], '2026-12-06', 3,
    );
    expect(out.asOf).toBe('2026-12-06');
    expect(out.data[0]).toEqual({
      crop: { id: 17n, name: 'Okra', category: 'VEGETABLE' }, localName: null, description: 'Tender pods',
      status: 'AVAILABLE', manual: false, shelfLifeDays: 5, lastHarvestDate: '2026-12-04',
      photo: { url: 'https://p/okra.jpg', caption: null },
    });
    expect(out.data.map((d) => [d.status, d.manual])).toEqual([
      ['AVAILABLE', false], ['LOW', false], ['AVAILABLE', true], ['UNAVAILABLE', false],
    ]);
    expect(out.data[3]).toMatchObject({ lastHarvestDate: null, photo: null });
    for (const d of out.data) for (const k of ['harvestedKg', 'soldKg', 'notes']) expect(d).not.toHaveProperty(k);
    // The default clock works too.
    s.repo.saleableCrops.mockResolvedValueOnce([]);
    expect((await s.svc.availability('kovana')).data).toEqual([]);
  });

  it('lists trees without notes', async () => {
    const s = makeService();
    const tree = {
      id: 3n, tag: 'S-001', taggedDate: new Date('2026-09-06'), health: 'HEALTHY',
      crop: { id: 5n, name: 'Shisham', category: 'TREE' }, zone: { name: 'Native Forest' },
      checks: [{
        id: 8n, checkDate: new Date('2026-11-01'),
        photos: [
          { url: 'https://p/full.jpg', caption: 'Photo Full', takenAt: new Date('2026-11-01T04:00:00Z') },
          { url: 'https://p/trunk.jpg', caption: 'Photo Trunk', takenAt: null },
        ],
      }],
    } as unknown as PublicTreeRow;
    s.repo.listTrees.mockResolvedValueOnce([tree, { ...tree, id: 4n, tag: 'S-002', taggedDate: null, zone: null, checks: [] }]);
    const out = await s.svc.trees('kovana');
    expect(s.repo.listTrees).toHaveBeenCalledWith('f1');
    expect(out.data[0]).toEqual({
      id: 3n, tag: 'S-001', crop: { id: 5n, name: 'Shisham', category: 'TREE' }, zone: 'Native Forest', health: 'HEALTHY',
      taggedDate: '2026-09-06',
      checks: [{ id: 8n, date: '2026-11-01', photos: [
        { url: 'https://p/full.jpg', caption: 'Photo Full', takenAt: '2026-11-01T04:00:00.000Z' },
        { url: 'https://p/trunk.jpg', caption: 'Photo Trunk', takenAt: null },
      ] }],
    });
    expect(out.data[1]).toMatchObject({ zone: null, taggedDate: null, checks: [] });
    expect(toPublicTree(tree)).not.toHaveProperty('notes');
  });
});

describe('PublicRepository', () => {
  let prisma: PrismaMock;
  let repo: PublicRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new PublicRepository(prisma as unknown as PrismaService);
  });

  it('finds only active farms', async () => {
    await repo.findFarm('kovana');
    expect(prisma.farm.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: 'kovana', isActive: true } }));
    await repo.firstHarvest('f1');
    expect(prisma.harvest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1' }, orderBy: { harvestDate: 'asc' } }));
  });

  it('lists harvests without notes or people, after a cursor', async () => {
    await repo.listHarvests({ farmId: 'f1' }, 3);
    const first = vi.mocked(prisma.harvest.findMany).mock.lastCall![0] as Record<string, unknown>;
    expect(first.where).toEqual({ farmId: 'f1', harvestDate: undefined });
    expect(first).not.toHaveProperty('cursor');
    const select = first.select as Record<string, unknown>;
    for (const key of ['notes', 'worker', 'workerId', 'enteredBy', 'createdBy', 'clientId']) expect(select).not.toHaveProperty(key);

    await repo.listHarvests({ farmId: 'f1' }, 3, { date: new Date('2026-11-29'), id: 8n });
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', harvestDate: undefined, OR: [{ harvestDate: { lt: new Date('2026-11-29') } }, { harvestDate: new Date('2026-11-29'), id: { lt: 8n } }] },
    }));
    expect(vi.mocked(prisma.harvest.findMany).mock.lastCall![0]).not.toHaveProperty('cursor');

    await repo.listHarvests({ farmId: 'f1', from: new Date('2026-01-01') }, 3, 8n);
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', harvestDate: { gte: new Date('2026-01-01'), lte: undefined } },
      cursor: { id: 8n },
      skip: 1,
    }));
  });

  it('adds up kilograms in the database, reads baselines, active crops and partner keys', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    const sqlOf = () => {
      const [strings, ...values] = (prisma.$queryRaw as unknown as { mock: { lastCall: unknown } }).mock.lastCall as [TemplateStringsArray, ...unknown[]];
      return Prisma.sql(strings, ...values);
    };
    await repo.harvestGroups({ farmId: 'f1' }, 'crop');
    expect(sqlOf().sql).toContain('c.id::text');
    expect(sqlOf().values).toEqual(['f1']);
    await repo.harvestGroups({ farmId: 'f1', from: new Date('2026-01-01'), to: new Date('2026-01-31') }, 'month');
    expect(sqlOf().sql).toContain("to_char(h.harvest_date, 'YYYY-MM')");
    expect(sqlOf().values).toEqual(['f1', '2026-01-01', '2026-01-31']);
    await repo.findPartnerKey('abc');
    expect(prisma.partnerKey.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { keyHash: 'abc' } }));
    const at = new Date();
    await repo.touchPartnerKey(3n, at);
    expect(prisma.partnerKey.update).toHaveBeenCalledWith({ where: { id: 3n }, data: { lastUsedAt: at } });
    await repo.cropBaselines('f1');
    expect(prisma.crop.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', baselineKg: { gt: 0 } } }));
    await repo.listCrops('f1');
    expect(prisma.crop.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: true } }));
  });

  it('reads saleable crops, stock windows in one query, and trees without notes', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    await repo.saleableCrops('f1');
    expect(prisma.crop.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', active: true, category: { not: 'TREE' } },
    }));
    expect(await repo.stockWindows([], '2026-12-05', 3)).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    await repo.stockWindows([{ id: 17n, days: 5 }, { id: 2n, days: 3 }], '2026-12-05', 3);
    const [strings, ...values] = (prisma.$queryRaw as unknown as { mock: { lastCall: unknown } }).mock.lastCall as [TemplateStringsArray, ...unknown[]];
    const sql = Prisma.sql(strings, ...values);
    expect(sql.values).toContain('2026-12-05');
    expect(sql.values).toContainEqual(['17', '2']);
    expect(sql.values).toContainEqual([5, 3]);
    expect(sql.sql).toContain("p.source <> 'GOOGLE_DRIVE'");

    await repo.listTrees('f1');
    const call = vi.mocked(prisma.tree.findMany).mock.lastCall![0] as { where: unknown; select: Record<string, unknown> };
    expect(call.where).toEqual({ farmId: 'f1' });
    for (const key of ['notes', 'createdBy', 'enteredBy', 'clientId']) expect(call.select).not.toHaveProperty(key);
    const checks = call.select.checks as { select: Record<string, unknown> };
    for (const key of ['notes', 'worker', 'workerId', 'createdBy']) expect(checks.select).not.toHaveProperty(key);
  });
});

describe('PublicController', () => {
  it('delegates to the service', async () => {
    const svc = {
      farm: vi.fn(async () => 'f'),
      harvestSummary: vi.fn(async () => 's'),
      harvests: vi.fn(async () => 'h'),
      crops: vi.fn(async () => 'c'),
      availability: vi.fn(async () => 'a'),
      trees: vi.fn(async () => 't'),
    };
    const ctl = new PublicController(svc as unknown as PublicService);
    expect(await ctl.farm('kovana')).toBe('f');
    expect(await ctl.harvestSummary('kovana', { groupBy: 'month' })).toBe('s');
    expect(await ctl.harvests('kovana', { limit: 2 })).toBe('h');
    expect(await ctl.crops('kovana')).toBe('c');
    expect(await ctl.availability('kovana')).toBe('a');
    expect(await ctl.trees('kovana')).toBe('t');
    expect(svc.harvests).toHaveBeenCalledWith('kovana', { limit: 2 });
    expect(PUBLIC_CACHE).toMatch(/^public, /);
  });
});

describe('public validation', () => {
  it('checks list and summary queries', async () => {
    const ok = await check(PublicHarvestListQueryDto, { limit: '20', cursor: '42', from: '2026-01-01' });
    expect(ok.errors).toHaveLength(0);
    expect(ok.instance.limit).toBe(20);
    expect((await check(PublicHarvestListQueryDto, { cursor: encodeCursor(new Date('2026-11-29'), 8n) })).errors).toHaveLength(0);
    expect((await check(PublicHarvestListQueryDto, { limit: '201', cursor: 'x y', to: 'nope' })).properties.sort())
      .toEqual(['cursor', 'limit', 'to']);
    expect((await check(PublicHarvestSummaryQueryDto, { groupBy: 'month' })).errors).toHaveLength(0);
    expect((await check(PublicHarvestSummaryQueryDto, { groupBy: 'worker' })).properties).toEqual(['groupBy']);
  });
});
