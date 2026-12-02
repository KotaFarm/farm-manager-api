import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { HarvestQuality, PhotoSource } from '@prisma/client';
import { HarvestsService } from '../../../src/modules/harvests/harvests.service';
import {
  HarvestsRepository,
  type HarvestRecord,
} from '../../../src/modules/harvests/harvests.repository';
import {
  HarvestReportsController,
  HarvestsController,
} from '../../../src/modules/harvests/harvests.controller';
import { publicHarvestFarms } from '../../../src/modules/harvests/harvests.service';
import { PublicHarvestsController } from '../../../src/modules/harvests/public-harvests.controller';
import { enteredByLabel, round2, toHarvestView } from '../../../src/modules/harvests/harvest.view';
import {
  CreateHarvestDto,
  HarvestQueryDto,
  HarvestReportQueryDto,
  PublicHarvestQueryDto,
  UpdateHarvestDto,
} from '../../../src/modules/harvests/dto/harvest.dto';
import { CropsController } from '../../../src/modules/crops/crops.controller';
import type { CropsService } from '../../../src/modules/crops/crops.service';
import type { FarmsService } from '../../../src/modules/farms/farms.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const workerCtx: FarmContext = {
  farmId: 'f1',
  role: 'worker',
  permissions: ['field:write', 'field:read'],
  principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' },
};
const memberCtx: FarmContext = {
  farmId: 'f1',
  role: 'admin',
  permissions: [],
  principal: { kind: 'member', userId: 'u1', email: 'o@x.y' },
};

const okra = { id: 17n, name: 'Okra', localName: 'भिंडी' };
const guava = { id: 15n, name: 'Guava', localName: null };

function record(over: Partial<HarvestRecord> = {}): HarvestRecord {
  return {
    id: 1n,
    farmId: 'f1',
    cropId: 17n,
    harvestDate: new Date('2026-11-29T00:00:00Z'),
    weightKg: '2.5' as never,
    quality: HarvestQuality.HIGH,
    unitCount: null,
    unitLabel: null,
    notes: 'Tender pods',
    clientId: 'client-123',
    workerId: 'w1',
    createdBy: null,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    updatedAt: new Date('2026-11-29T10:00:00Z'),
    crop: okra,
    worker: { id: 'w1', name: 'Ramesh' },
    enteredBy: null,
    editedBy: null,
    photos: [{ id: 1n, harvestId: 1n, url: 'https://p/1.jpg', source: PhotoSource.SUPABASE, caption: null, sortOrder: 0, createdAt: new Date() }],
    ...over,
  } as HarvestRecord;
}

function makeService() {
  const repo = {
    create: vi.fn(async () => record()),
    findByClientId: vi.fn(async (): Promise<HarvestRecord | null> => null),
    findById: vi.fn(async (): Promise<{ id: bigint; workerId: string | null; createdAt: Date } | null> => ({ id: 1n, workerId: 'w1', createdAt: new Date() })),
    findCrop: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 17n })),
    update: vi.fn(async () => record()),
    delete: vi.fn(async () => ({})),
    list: vi.fn(async (): Promise<HarvestRecord[]> => [record()]),
    publicListForFarm: vi.fn(async () => ['public']),
    cropBaselines: vi.fn(async (): Promise<{ id: bigint; name: string; baselineKg: unknown }[]> => []),
  };
  const crops = { resolveOrCreate: vi.fn(async () => ({ id: 99n })) };
  const farms = { findBySlug: vi.fn() };
  const svc = new HarvestsService(
    repo as unknown as HarvestsRepository,
    crops as unknown as CropsService,
    farms as unknown as FarmsService,
  );
  return { svc, repo, crops, farms };
}

const base = { harvestDate: '2026-11-29', cropId: '17', weightKg: 2.5 } as CreateHarvestDto;

describe('HarvestsService.create', () => {
  let s: ReturnType<typeof makeService>;
  beforeEach(() => {
    s = makeService();
  });

  it('records a worker as the worker, with photos and a trimmed note', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const out = await s.svc.create(workerCtx, {
      ...base,
      quality: HarvestQuality.HIGH,
      notes: '  Tender pods ',
      clientId: 'client-123',
      photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: PhotoSource.SUPABASE }],
    });
    expect(s.repo.findCrop).toHaveBeenCalledWith('f1', 17n);
    expect(s.repo.create).toHaveBeenCalledWith({
      farmId: 'f1',
      cropId: 17n,
      harvestDate: new Date('2026-11-29'),
      weightKg: 2.5,
      quality: HarvestQuality.HIGH,
      notes: 'Tender pods',
      clientId: 'client-123',
      workerId: 'w1',
      createdBy: undefined,
      photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: PhotoSource.SUPABASE }],
    });
    expect(out.weightKg).toBe(2.5);
    expect(out.enteredByLabel).toBe('Ramesh');
  });

  it('records a member as the person who entered it; blank notes become nothing', async () => {
    await s.svc.create(memberCtx, { ...base, notes: '   ' });
    expect(s.repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: 'u1', workerId: undefined, notes: undefined, photos: [] }),
    );
    expect(s.repo.findByClientId).not.toHaveBeenCalled();
  });

  it('lets members type a crop name (resolved by alias or created)', async () => {
    await s.svc.create(memberCtx, { harvestDate: '2026-11-29', crop: 'Bhindi', weightKg: 1 } as CreateHarvestDto);
    expect(s.crops.resolveOrCreate).toHaveBeenCalledWith('f1', 'Bhindi');
    expect(s.repo.create).toHaveBeenCalledWith(expect.objectContaining({ cropId: 99n }));
  });

  it('makes workers pick a crop from the list', async () => {
    await expect(
      s.svc.create(workerCtx, { harvestDate: '2026-11-29', crop: 'Kiwi', weightKg: 1 } as CreateHarvestDto),
    ).rejects.toThrow('Pick a crop');
    await expect(
      s.svc.create(memberCtx, { harvestDate: '2026-11-29', weightKg: 1 } as CreateHarvestDto),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(s.crops.resolveOrCreate).not.toHaveBeenCalled();
  });

  it("rejects another farm's crop", async () => {
    s.repo.findCrop.mockResolvedValueOnce(null);
    await expect(s.svc.create(workerCtx, base)).rejects.toThrow('Unknown crop');
    expect(s.repo.create).not.toHaveBeenCalled();
  });

  it('returns the saved harvest on an offline retry instead of saving twice', async () => {
    s.repo.findByClientId.mockResolvedValueOnce(record({ id: 5n }));
    const out = await s.svc.create(workerCtx, { ...base, clientId: 'client-123' });
    expect(out.id).toBe(5n);
    expect(s.repo.create).not.toHaveBeenCalled();
  });

  it('keeps the first copy when two retries arrive at once', async () => {
    s.repo.create.mockRejectedValueOnce({ code: 'P2002' });
    s.repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(record({ id: 6n }));
    expect((await s.svc.create(workerCtx, { ...base, clientId: 'client-123' })).id).toBe(6n);
  });

  it('rethrows other errors', async () => {
    s.repo.create.mockRejectedValueOnce(new Error('db down'));
    await expect(s.svc.create(workerCtx, base)).rejects.toThrow('db down');
    s.repo.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(s.svc.create(workerCtx, base)).rejects.toEqual({ code: 'P2002' });
    s.repo.create.mockRejectedValueOnce({ code: 'P2002' });
    s.repo.findByClientId.mockResolvedValue(null);
    await expect(s.svc.create(workerCtx, { ...base, clientId: 'client-123' })).rejects.toEqual({ code: 'P2002' });
  });
});

describe('HarvestsService reads, fixes and totals', () => {
  let s: ReturnType<typeof makeService>;
  beforeEach(() => {
    s = makeService();
  });

  it('workers only see their own harvests', async () => {
    await s.svc.list(workerCtx, { cropId: '17', from: '2026-11-01', to: '2026-11-30' });
    expect(s.repo.list).toHaveBeenCalledWith(
      { farmId: 'f1', cropId: 17n, from: new Date('2026-11-01'), to: new Date('2026-11-30'), workerId: 'w1' },
      50,
    );
    await s.svc.list(memberCtx, { limit: 5 });
    expect(s.repo.list).toHaveBeenLastCalledWith(
      { farmId: 'f1', cropId: undefined, from: undefined, to: undefined, workerId: undefined },
      5,
    );
  });

  it('updates only what was sent; null clears grade and notes', async () => {
    await s.svc.update(memberCtx, '1', { weightKg: 3, notes: ' fixed ' });
    expect(s.repo.update).toHaveBeenCalledWith(1n, {
      harvestDate: undefined, cropId: undefined, weightKg: 3, quality: undefined, notes: 'fixed', updatedBy: 'u1',
    });
    expect(s.repo.findCrop).not.toHaveBeenCalled();
    await s.svc.update(memberCtx, '1', { cropId: '17', harvestDate: '2026-11-28', quality: null, notes: null });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, {
      harvestDate: new Date('2026-11-28'), cropId: 17n, weightKg: undefined, quality: null, notes: null, updatedBy: 'u1',
    });
    await s.svc.update(memberCtx, '1', { notes: '  ' });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ notes: null }));
    await s.svc.update(memberCtx, '1', {});
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ notes: undefined }));
  });

  it('refuses to update a missing harvest or move it to an unknown crop', async () => {
    s.repo.findById.mockResolvedValueOnce(null);
    await expect(s.svc.update(memberCtx, '9', {})).rejects.toBeInstanceOf(NotFoundException);
    s.repo.findCrop.mockResolvedValueOnce(null);
    await expect(s.svc.update(memberCtx, '1', { cropId: '5' })).rejects.toThrow('Unknown crop');
    expect(s.repo.update).not.toHaveBeenCalled();
  });

  it('a worker fixes or deletes only their own harvest, for 24 hours', async () => {
    await s.svc.update(workerCtx, '1', { weightKg: 4 });
    expect(s.repo.update).toHaveBeenCalledWith(1n, expect.objectContaining({ weightKg: 4, updatedBy: undefined }));
    expect(await s.svc.remove(workerCtx, '1')).toEqual({ deleted: true });
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w2', createdAt: new Date() });
    await expect(s.svc.update(workerCtx, '1', { weightKg: 4 })).rejects.toBeInstanceOf(ForbiddenException);
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w1', createdAt: new Date(Date.now() - 25 * 3600_000) });
    await expect(s.svc.remove(workerCtx, '1')).rejects.toThrow('only your own entries, for 24 hours');
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: null, createdAt: new Date() });
    await expect(s.svc.remove(workerCtx, '1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('deletes within the farm only', async () => {
    expect(await s.svc.remove(memberCtx, '1')).toEqual({ deleted: true });
    expect(s.repo.findById).toHaveBeenCalledWith('f1', 1n);
    expect(s.repo.delete).toHaveBeenCalledWith(1n);
    s.repo.findById.mockResolvedValueOnce(null);
    await expect(s.svc.remove(memberCtx, '2')).rejects.toBeInstanceOf(NotFoundException);
  });

  const rows = () => [
    record({ id: 1n, weightKg: '0.1' as never }),
    record({ id: 2n, weightKg: '0.2' as never, quality: HarvestQuality.MEDIUM }),
    record({
      id: 3n, crop: guava, cropId: 15n, weightKg: '5' as never, quality: null,
      harvestDate: new Date('2026-10-02T00:00:00Z'), worker: null, workerId: null,
      enteredBy: { id: 'u1', fullName: 'Gagan', email: 'g@x.y' },
    }),
    record({ id: 4n, crop: guava, cropId: 15n, weightKg: '1' as never, quality: HarvestQuality.LOW, worker: null, workerId: null }),
  ];

  it('totals kilograms by crop, biggest first', async () => {
    s.repo.list.mockResolvedValueOnce(rows());
    const out = await s.svc.report(memberCtx, { groupBy: 'crop' });
    expect(s.repo.list).toHaveBeenCalledWith(expect.objectContaining({ farmId: 'f1' }), 20000, 'asc');
    expect(out).toEqual({
      groupBy: 'crop',
      from: null,
      to: null,
      totals: { weightKg: 6.3, count: 4, baselineKg: 0 },
      groups: [
        { key: 'crop:15', label: 'Guava', weightKg: 6, count: 2 },
        { key: 'crop:17', label: 'Okra', weightKg: 0.3, count: 2 },
      ],
    });
  });

  it('totals by month, grade and worker', async () => {
    s.repo.list.mockResolvedValue(rows());
    const month = await s.svc.report(memberCtx, { groupBy: 'month', from: '2026-10-01', to: '2026-11-30' });
    expect(month.from).toBe('2026-10-01');
    expect(month.groups.map((g) => g.label)).toEqual(['2026-10', '2026-11']);
    const grade = await s.svc.report(memberCtx, { groupBy: 'grade' });
    expect(grade.groups.map((g) => g.label)).toEqual(['Not graded', 'Low', 'Medium', 'High']);
    const worker = await s.svc.report(memberCtx, { groupBy: 'worker' });
    expect(worker.groups).toEqual([
      { key: 'by:u1', label: 'Gagan', weightKg: 5, count: 1 },
      { key: 'by:unknown', label: 'Unknown', weightKg: 1, count: 1 },
      { key: 'by:w1', label: 'Ramesh', weightKg: 0.3, count: 2 },
    ]);
  });

  it('adds pre-tracking baselines to an all-time report for members, like the Harvest Meter', async () => {
    s.repo.list.mockResolvedValueOnce(rows());
    s.repo.cropBaselines.mockResolvedValueOnce([
      { id: 15n, name: 'Guava', baselineKg: '1.5' },
      { id: 1n, name: 'Tomato', baselineKg: '91.95' },
    ]);
    const out = await s.svc.report(memberCtx, { groupBy: 'crop' });
    expect(s.repo.cropBaselines).toHaveBeenCalledWith('f1');
    expect(out.totals).toEqual({ weightKg: 99.75, count: 4, baselineKg: 93.45 });
    expect(out.groups).toEqual([
      { key: 'crop:1', label: 'Tomato', weightKg: 91.95, count: 0 },
      { key: 'crop:15', label: 'Guava', weightKg: 7.5, count: 2 },
      { key: 'crop:17', label: 'Okra', weightKg: 0.3, count: 2 },
    ]);
  });

  it('counts baselines in the total only when grouped another way', async () => {
    s.repo.list.mockResolvedValueOnce(rows());
    s.repo.cropBaselines.mockResolvedValueOnce([{ id: 1n, name: 'Tomato', baselineKg: '10' }]);
    const out = await s.svc.report(memberCtx, { groupBy: 'month' });
    expect(out.totals).toEqual({ weightKg: 16.3, count: 4, baselineKg: 10 });
    expect(out.groups.map((g) => g.label)).toEqual(['2026-10', '2026-11']);
  });

  it('leaves baselines out of dated periods and workers\' reports', async () => {
    s.repo.list.mockResolvedValue(rows());
    const dated = await s.svc.report(memberCtx, { groupBy: 'crop', from: '2026-10-01' });
    const worker = await s.svc.report(workerCtx, { groupBy: 'crop' });
    expect(s.repo.cropBaselines).not.toHaveBeenCalled();
    expect(dated.totals.baselineKg).toBe(0);
    expect(worker.totals).toEqual({ weightKg: 6.3, count: 4, baselineKg: 0 });
  });

  it('orders equal totals by name', async () => {
    s.repo.list.mockResolvedValueOnce([record({ crop: okra }), record({ crop: guava, cropId: 15n })]);
    const out = await s.svc.report(memberCtx, { groupBy: 'crop' });
    expect(out.groups.map((g) => g.label)).toEqual(['Guava', 'Okra']);
  });

  it('exports one CSV row per harvest', async () => {
    s.repo.list.mockResolvedValueOnce([
      record({ notes: '=HACK()', photos: [] }),
      record({ quality: null, notes: null }),
    ]);
    const csv = await s.svc.exportCsv(memberCtx, {});
    expect(csv.split('\r\n')).toEqual([
      'Date,Crop,Weight (kg),Grade,Entered by,Notes,Photos',
      "2026-11-29,Okra,2.5,HIGH,Ramesh,'=HACK(),",
      '2026-11-29,Okra,2.5,,Ramesh,,https://p/1.jpg',
      '',
    ]);
  });

  it('serves the public feed only for farms that chose one', async () => {
    await expect(s.svc.publicListBySlug('other-farm')).rejects.toBeInstanceOf(NotFoundException);
    expect(s.farms.findBySlug).not.toHaveBeenCalledWith('other-farm');
    vi.stubEnv('PUBLIC_HARVEST_FARMS', ' kovana , other-farm ,');
    expect(publicHarvestFarms()).toEqual(['kovana', 'other-farm']);
    s.farms.findBySlug.mockResolvedValueOnce({ id: 'f2' });
    expect(await s.svc.publicListBySlug('other-farm')).toEqual(['public']);
    vi.unstubAllEnvs();
  });

  it('serves the public feed by slug', async () => {
    s.farms.findBySlug.mockResolvedValueOnce({ id: 'f1' });
    expect(await s.svc.publicListBySlug('kovana', 5)).toEqual(['public']);
    expect(s.repo.publicListForFarm).toHaveBeenCalledWith('f1', 5);
    s.farms.findBySlug.mockResolvedValueOnce(null); // listed, but inactive or gone
    await expect(s.svc.publicListBySlug('kovana')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('harvest view', () => {
  it('rounds and labels', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(enteredByLabel(record({ worker: null, enteredBy: { id: 'u1', fullName: null, email: 'o@x.y' } }))).toBe('o@x.y');
    expect(enteredByLabel(record({ worker: null, enteredBy: { id: 'u1', fullName: null, email: null } }))).toBe('Unknown');
    expect(toHarvestView(record()).editedByLabel).toBeNull();
    expect(toHarvestView(record({ editedBy: { fullName: 'Gagan', email: null } })).editedByLabel).toBe('Gagan');
    expect(toHarvestView(record()).photos).toEqual([{ url: 'https://p/1.jpg', caption: null }]);
  });
});

describe('HarvestsRepository', () => {
  let prisma: ReturnType<typeof mockPrisma>;
  let repo: HarvestsRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new HarvestsRepository(prisma as unknown as PrismaService);
  });

  it('writes harvests with ordered photos', async () => {
    await repo.create({
      farmId: 'f1', cropId: 1n, harvestDate: new Date(), weightKg: 1, workerId: 'w1',
      photos: [{ url: 'u1' }, { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c' }],
    });
    const data = prisma.harvest.create.mock.calls[0][0].data;
    expect(data.workerId).toBe('w1');
    expect(data.photos.create).toEqual([
      { url: 'u1', source: PhotoSource.EXTERNAL, caption: undefined, sortOrder: 0 },
      { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c', sortOrder: 1 },
    ]);
  });

  it('looks things up within the farm', async () => {
    await repo.findByClientId('f1', 'c1');
    expect(prisma.harvest.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId_clientId: { farmId: 'f1', clientId: 'c1' } },
    }));
    await repo.findById('f1', 2n);
    expect(prisma.harvest.findFirst).toHaveBeenCalledWith({ where: { id: 2n, farmId: 'f1' }, select: { id: true, workerId: true, createdAt: true } });
    await repo.findCrop('f1', 3n);
    expect(prisma.crop.findFirst).toHaveBeenCalledWith({ where: { id: 3n, farmId: 'f1' }, select: { id: true } });
    await repo.cropBaselines('f1');
    expect(prisma.crop.findMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', baselineKg: { gt: 0 } },
      select: { id: true, name: true, baselineKg: true },
    });
  });

  it('updates and deletes by id', async () => {
    await repo.update(1n, { weightKg: 2 });
    expect(prisma.harvest.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1n }, data: { weightKg: 2 } }));
    await repo.delete(1n);
    expect(prisma.harvest.delete).toHaveBeenCalledWith({ where: { id: 1n } });
  });

  it('lists with filters, newest first by default', async () => {
    await repo.list({ farmId: 'f1' }, 10);
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', cropId: undefined, workerId: undefined, harvestDate: undefined },
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
      take: 10,
    }));
    const from = new Date('2026-11-01');
    await repo.list({ farmId: 'f1', from, cropId: 1n, workerId: 'w1' }, 5, 'asc');
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', cropId: 1n, workerId: 'w1', harvestDate: { gte: from, lte: undefined } },
      orderBy: [{ harvestDate: 'asc' }, { id: 'asc' }],
    }));
  });

  it('public feed has a default limit', async () => {
    await repo.publicListForFarm('f1');
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 200 }));
  });

  it('public feed never sends notes', async () => {
    await repo.publicListForFarm('f1');
    const arg = vi.mocked(prisma.harvest.findMany).mock.lastCall![0] as { select: Record<string, unknown> };
    expect(arg.select).not.toHaveProperty('notes');
    expect(arg.select).toHaveProperty('photos');
  });
});

describe('controllers', () => {
  const s = {
    create: vi.fn(async () => 'c'),
    list: vi.fn(async () => 'l'),
    exportCsv: vi.fn(async () => 'csv'),
    update: vi.fn(async () => 'u'),
    remove: vi.fn(async () => 'd'),
    report: vi.fn(async () => 'r'),
    publicListBySlug: vi.fn(async () => 'p'),
  };
  const svc = s as unknown as HarvestsService;

  it('delegate to the service', async () => {
    const ctl = new HarvestsController(svc);
    expect(await ctl.create(workerCtx, base)).toBe('c');
    expect(await ctl.list(workerCtx, {})).toBe('l');
    expect(await ctl.export(memberCtx, {})).toBe('csv');
    expect(await ctl.update(memberCtx, '1', {})).toBe('u');
    expect(await ctl.remove(memberCtx, '1')).toBe('d');
    expect(await new HarvestReportsController(svc).harvest(memberCtx, { groupBy: 'crop' })).toBe('r');
    expect(await new PublicHarvestsController(svc).list('kovana', { limit: 3 })).toBe('p');
    expect(s.publicListBySlug).toHaveBeenCalledWith('kovana', 3);
  });

  it('crops controller lists the farm crops for workers and members', async () => {
    const crops = { list: vi.fn(async () => ['okra']) };
    expect(await new CropsController(crops as unknown as CropsService).list(workerCtx)).toEqual(['okra']);
    expect(crops.list).toHaveBeenCalledWith('f1');
  });
});

describe('validation', () => {
  it('accepts a harvest and rejects bad input', async () => {
    const ok = await check(CreateHarvestDto, {
      harvestDate: '2026-11-29', cropId: 17, weightKg: 0.18, quality: 'HIGH', clientId: 'abcd-1234',
      photos: [{ url: 'https://example.com/p.jpg', source: 'SUPABASE' }],
    });
    expect(ok.errors).toHaveLength(0);
    expect(ok.instance.cropId).toBe('17');
    const bad = await check(CreateHarvestDto, {
      harvestDate: 'x', cropId: 'abc', crop: '', weightKg: 0.175, quality: 'GREAT', clientId: 'a:b',
    });
    expect(bad.properties.sort()).toEqual(['clientId', 'crop', 'cropId', 'harvestDate', 'quality', 'weightKg']);
  });

  it('allows null to clear fields on update', async () => {
    expect((await check(UpdateHarvestDto, { quality: null, notes: null })).errors).toHaveLength(0);
    expect((await check(UpdateHarvestDto, { quality: 'X', weightKg: 0 })).properties.sort()).toEqual(['quality', 'weightKg']);
  });

  it('checks queries', async () => {
    expect((await check(HarvestQueryDto, { limit: '20', cropId: '3' })).instance.limit).toBe(20);
    expect((await check(HarvestQueryDto, { limit: '0', cropId: 'x' })).properties.sort()).toEqual(['cropId', 'limit']);
    expect((await check(HarvestReportQueryDto, { groupBy: 'zone' })).properties).toEqual(['groupBy']);
    expect((await check(PublicHarvestQueryDto, { limit: '5' })).instance.limit).toBe(5);
  });
});
