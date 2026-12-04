import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { HarvestQuality } from '@prisma/client';
import { PublicService, publicFarms, toPublicHarvest } from '../../../src/modules/public/public.service';
import { PublicRepository, type PublicHarvestRow } from '../../../src/modules/public/public.repository';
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
});

describe('PublicController', () => {
  it('delegates to the service', async () => {
    const svc = {
      farm: vi.fn(async () => 'f'),
      harvestSummary: vi.fn(async () => 's'),
      harvests: vi.fn(async () => 'h'),
      crops: vi.fn(async () => 'c'),
    };
    const ctl = new PublicController(svc as unknown as PublicService);
    expect(await ctl.farm('kovana')).toBe('f');
    expect(await ctl.harvestSummary('kovana', { groupBy: 'month' })).toBe('s');
    expect(await ctl.harvests('kovana', { limit: 2 })).toBe('h');
    expect(await ctl.crops('kovana')).toBe('c');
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
