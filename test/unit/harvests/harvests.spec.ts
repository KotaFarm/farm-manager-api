import type { NotificationsService } from '../../../src/modules/notifications/notifications.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { HarvestQuality, PhotoSource, Prisma } from '@prisma/client';
import { decodeCursor } from '../../../src/common/utils/query.dto';
import { HarvestsService } from '../../../src/modules/harvests/harvests.service';
import type { MonthGroupRow } from '../../../src/modules/harvests/harvest-months.logic';
import {
  HarvestsRepository,
  type HarvestRecord,
} from '../../../src/modules/harvests/harvests.repository';
import {
  HarvestReportsController,
  HarvestsController,
} from '../../../src/modules/harvests/harvests.controller';
import { enteredByLabel, round2, toFarmHarvestView, toHarvestView } from '../../../src/modules/harvests/harvest.view';
import {
  CreateHarvestDto,
  FarmHarvestsQueryDto,
  HarvestQueryDto,
  HarvestReportQueryDto,
  UpdateHarvestDto,
} from '../../../src/modules/harvests/dto/harvest.dto';
import { CropsController } from '../../../src/modules/crops/crops.controller';
import type { CropsService } from '../../../src/modules/crops/crops.service';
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
    findById: vi.fn(async (): Promise<{ id: bigint; workerId: string | null; createdAt: Date; photos: { url: string }[] } | null> => ({ id: 1n, workerId: 'w1', createdAt: new Date(), photos: [] })),
    findCrop: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 17n })),
    update: vi.fn(async () => record()),
    delete: vi.fn(async () => ({})),
    list: vi.fn(async (): Promise<HarvestRecord[]> => [record()]),
    exportPage: vi.fn(async (): Promise<HarvestRecord[]> => []),
    reportGroups: vi.fn(async (): Promise<{ key: string; label: string; weightKg: number; count: number }[]> => []),
    monthGroups: vi.fn(async (): Promise<MonthGroupRow[]> => []),
    cropBaselines: vi.fn(async (): Promise<{ id: bigint; name: string; baselineKg: unknown }[]> => []),
  };
  const crops = { resolveOrCreate: vi.fn(async () => ({ id: 99n })) };
  const notifications = { newHarvest: vi.fn() };
  const svc = new HarvestsService(
    repo as unknown as HarvestsRepository,
    crops as unknown as CropsService,
    notifications as unknown as NotificationsService,
  );
  return { svc, repo, crops, notifications };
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
      photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: PhotoSource.SUPABASE, takenAt: null, latitude: null, longitude: null }],
    });
    expect(out.weightKg).toBe(2.5);
    expect(out.enteredByLabel).toBe('Ramesh');
    // Owners and Managers hear about the new harvest.
    expect(s.notifications.newHarvest).toHaveBeenCalledWith(workerCtx, out);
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
    expect(s.repo.create).not.toHaveBeenCalled();    expect(s.notifications.newHarvest).not.toHaveBeenCalled();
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
      undefined,
    );
    await s.svc.list(memberCtx, { limit: 5 });
    expect(s.repo.list).toHaveBeenLastCalledWith(
      { farmId: 'f1', cropId: undefined, from: undefined, to: undefined, workerId: undefined },
      5,
      undefined,
    );
  });

  it("the farm's harvests: everyone's, the last farm days, no notes, the caller's own marked", async () => {
    s.repo.list.mockResolvedValueOnce([record(), record({ id: 2n, workerId: 'w2', worker: { id: 'w2', name: 'Prabha' } })]);
    // 20:00 UTC on Dec 9 is already Dec 10 on the farm (India).
    const rows = await s.svc.farmRecent(workerCtx, undefined, new Date('2026-12-09T20:00:00Z'));
    expect(s.repo.list).toHaveBeenCalledWith({ farmId: 'f1', from: new Date('2026-12-09T00:00:00Z') }, 200);
    expect(rows.map((r) => [r.enteredByLabel, r.mine])).toEqual([['Ramesh', true], ['Prabha', false]]);
    expect(rows[0]).not.toHaveProperty('notes');
    expect(rows[0]).not.toHaveProperty('clientId');
    expect(rows[0]).toMatchObject({ weightKg: 2.5, crop: okra, photos: [{ url: 'https://p/1.jpg', caption: null }] });
    s.repo.list.mockResolvedValueOnce([]);
    await s.svc.farmRecent(memberCtx, 7, new Date('2026-12-10T05:00:00Z'));
    expect(s.repo.list).toHaveBeenLastCalledWith({ farmId: 'f1', from: new Date('2026-12-04T00:00:00Z') }, 200);
    await s.svc.farmRecent(memberCtx);
    expect(s.repo.list).toHaveBeenCalledTimes(3);
  });

  it('marks a member\'s own entry as theirs, never a worker\'s it was entered for', () => {
    const byMe = record({ worker: null, enteredBy: { id: 'u1', fullName: 'Gagan', email: null } });
    expect(toFarmHarvestView(byMe, memberCtx.principal).mine).toBe(true);
    expect(toFarmHarvestView(record({ enteredBy: { id: 'u1', fullName: 'Gagan', email: null } }), memberCtx.principal).mine).toBe(false);
    expect(toFarmHarvestView(record({ worker: null }), workerCtx.principal).mine).toBe(false);
  });

  it('pages with a cursor when asked', async () => {
    s.repo.list.mockResolvedValueOnce([record({ id: 3n }), record({ id: 2n })]);
    const page = (await s.svc.list(memberCtx, { limit: 1, paged: true })) as { data: unknown[]; nextCursor: string };
    expect(page.data).toHaveLength(1);
    expect(decodeCursor(page.nextCursor)).toEqual({ date: new Date('2026-11-29'), id: 3n });
    s.repo.list.mockResolvedValueOnce([record({ id: 2n })]);
    expect(await s.svc.list(memberCtx, { limit: 1, paged: true, cursor: page.nextCursor })).toEqual({
      data: [expect.objectContaining({ id: 2n })],
      nextCursor: null,
    });
    expect(s.repo.list).toHaveBeenLastCalledWith(expect.anything(), 2, { date: new Date('2026-11-29'), id: 3n });
  });

  it('updates only what was sent; null clears grade and notes', async () => {
    await s.svc.update(memberCtx, '1', { weightKg: 3, notes: ' fixed ' });
    expect(s.repo.update).toHaveBeenCalledWith(1n, {
      harvestDate: undefined, cropId: undefined, weightKg: 3, quality: undefined, notes: 'fixed', updatedBy: 'u1', photos: [],
    }, undefined, 0);
    expect(s.repo.findCrop).not.toHaveBeenCalled();
    await s.svc.update(memberCtx, '1', { cropId: '17', harvestDate: '2026-11-28', quality: null, notes: null });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, {
      harvestDate: new Date('2026-11-28'), cropId: 17n, weightKg: undefined, quality: null, notes: null, updatedBy: 'u1', photos: [],
    }, undefined, 0);
    await s.svc.update(memberCtx, '1', { notes: '  ' });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ notes: null }), undefined, 0);
    await s.svc.update(memberCtx, '1', {});
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ notes: undefined }), undefined, 0);
  });

  it('adds photos after the harvest\'s own, each only once; a photo alone is not an edit', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const old = 'https://s.co/storage/v1/object/public/farm-photos/f1/old.jpg';
    const added = 'https://s.co/storage/v1/object/public/farm-photos/f1/new.jpg';
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w1', createdAt: new Date(), photos: [{ url: old }] });
    await s.svc.update(memberCtx, '1', { photos: [{ url: old }, { url: added }] });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({
      updatedBy: undefined,
      photos: [{ url: added, caption: undefined, source: PhotoSource.SUPABASE, takenAt: null, latitude: null, longitude: null }],
    }), undefined, 1);
    await s.svc.update(memberCtx, '1', { weightKg: 2, photos: [{ url: added }] });
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ updatedBy: 'u1' }), undefined, 0);
    await expect(s.svc.update(memberCtx, '1', { photos: [{ url: 'https://elsewhere/x.jpg' }] })).rejects.toThrow('uploaded through the app');
    vi.unstubAllEnvs();
  });

  it('with If-Match, saves only over the version the phone saw; else 409 EDIT_CONFLICT', async () => {
    await s.svc.update(memberCtx, '1', { weightKg: 2 }, 5);
    expect(s.repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ weightKg: 2 }), 5, 0);
    s.repo.update.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'P2025' }));
    await expect(s.svc.update(memberCtx, '1', { weightKg: 2 }, 5)).rejects.toMatchObject({ response: { code: 'EDIT_CONFLICT' } });
    s.repo.update.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'P2025' }));
    await expect(s.svc.update(memberCtx, '1', { weightKg: 2 })).rejects.toThrow('gone');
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
    expect(s.repo.update).toHaveBeenCalledWith(1n, expect.objectContaining({ weightKg: 4, updatedBy: undefined }), undefined, 0);
    expect(await s.svc.remove(workerCtx, '1')).toBeUndefined();
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w2', createdAt: new Date(), photos: [] });
    await expect(s.svc.update(workerCtx, '1', { weightKg: 4 })).rejects.toBeInstanceOf(ForbiddenException);
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w1', createdAt: new Date(Date.now() - 25 * 3600_000), photos: [] });
    await expect(s.svc.remove(workerCtx, '1')).rejects.toThrow('only your own entries, for 24 hours');
    s.repo.findById.mockResolvedValueOnce({ id: 1n, workerId: null, createdAt: new Date(), photos: [] });
    await expect(s.svc.remove(workerCtx, '1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('deletes within the farm only', async () => {
    expect(await s.svc.remove(memberCtx, '1')).toBeUndefined();
    expect(s.repo.findById).toHaveBeenCalledWith('f1', 1n);
    expect(s.repo.delete).toHaveBeenCalledWith('f1', 1n);
    s.repo.findById.mockResolvedValueOnce(null);
    await expect(s.svc.remove(memberCtx, '2')).rejects.toBeInstanceOf(NotFoundException);
  });

  // What the database adds up for these harvests: Okra 0.1 + 0.2 (w1),
  // Guava 5 (entered by u1, ungraded, October) + 1 (unknown, LOW).
  const byCrop = () => [
    { key: 'crop:17', label: 'Okra', weightKg: 0.30000000000000004, count: 2 },
    { key: 'crop:15', label: 'Guava', weightKg: '6' as never, count: '2' as never },
  ];

  it('answers each crop by month from the database; a worker gets their own', async () => {
    s.repo.monthGroups.mockResolvedValueOnce([
      { cropId: '15', name: 'Guava', localName: 'अमरूद', year: 2026, month: 12, weightKg: 64, count: 13 },
    ]);
    const out = await s.svc.months(memberCtx);
    expect(s.repo.monthGroups).toHaveBeenLastCalledWith(expect.objectContaining({ farmId: 'f1', workerId: undefined }));
    expect(out.crops[0]).toMatchObject({ name: 'Guava', best: [12], weightKg: 64 });
    await s.svc.months(workerCtx);
    expect(s.repo.monthGroups).toHaveBeenLastCalledWith(expect.objectContaining({ workerId: 'w1' }));
  });

  it('totals kilograms by crop from the database, biggest first', async () => {
    s.repo.reportGroups.mockResolvedValueOnce(byCrop());
    const out = await s.svc.report(memberCtx, { groupBy: 'crop' });
    expect(s.repo.reportGroups).toHaveBeenCalledWith(expect.objectContaining({ farmId: 'f1' }), 'crop');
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

  it('adds pre-tracking baselines to an all-time report for members, like the Harvest Meter', async () => {
    s.repo.reportGroups.mockResolvedValueOnce(byCrop());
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
    s.repo.reportGroups.mockResolvedValueOnce([
      { key: 'month:2026-11', label: '2026-11', weightKg: 1.3, count: 3 },
      { key: 'month:2026-10', label: '2026-10', weightKg: 5, count: 1 },
    ]);
    s.repo.cropBaselines.mockResolvedValueOnce([{ id: 1n, name: 'Tomato', baselineKg: '10' }]);
    const out = await s.svc.report(memberCtx, { groupBy: 'month' });
    expect(out.totals).toEqual({ weightKg: 16.3, count: 4, baselineKg: 10 });
    expect(out.groups.map((g) => g.label)).toEqual(['2026-10', '2026-11']);
  });

  it('leaves baselines out of dated periods and workers\' reports', async () => {
    s.repo.reportGroups.mockResolvedValue(byCrop());
    const dated = await s.svc.report(memberCtx, { groupBy: 'crop', from: '2026-10-01' });
    const worker = await s.svc.report(workerCtx, { groupBy: 'crop' });
    expect(s.repo.cropBaselines).not.toHaveBeenCalled();
    expect(dated.from).toBe('2026-10-01');
    expect(dated.totals.baselineKg).toBe(0);
    expect(worker.totals).toEqual({ weightKg: 6.3, count: 4, baselineKg: 0 });
    expect(s.repo.reportGroups).toHaveBeenLastCalledWith(expect.objectContaining({ workerId: 'w1' }), 'crop');
  });

  it('orders equal totals by name', async () => {
    s.repo.reportGroups.mockResolvedValueOnce([
      { key: 'crop:17', label: 'Okra', weightKg: 1, count: 1 },
      { key: 'crop:15', label: 'Guava', weightKg: 1, count: 1 },
    ]);
    const out = await s.svc.report(memberCtx, { groupBy: 'crop' });
    expect(out.groups.map((g) => g.label)).toEqual(['Guava', 'Okra']);
  });

  it('exports one CSV row per harvest', async () => {
    s.repo.exportPage.mockResolvedValueOnce([
      record({ notes: '=HACK()', photos: [] }),
      record({ quality: null, notes: null }),
    ]);
    const csv = await s.svc.exportCsv(memberCtx, {});
    expect(s.repo.exportPage).toHaveBeenCalledWith(expect.objectContaining({ farmId: 'f1' }), 2000, undefined);
    expect(csv.split('\r\n')).toEqual([
      'Date,Crop,Weight (kg),Grade,Entered by,Notes,Photos',
      "2026-11-29,Okra,2.5,HIGH,Ramesh,'=HACK(),",
      '2026-11-29,Okra,2.5,,Ramesh,,https://p/1.jpg',
      '',
    ]);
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
      { url: 'u1', source: PhotoSource.EXTERNAL, caption: undefined, sortOrder: 0, takenAt: null, latitude: null, longitude: null },
      { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c', sortOrder: 1, takenAt: null, latitude: null, longitude: null },
    ]);
  });

  it('looks things up within the farm', async () => {
    await repo.findByClientId('f1', 'c1');
    expect(prisma.harvest.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId_clientId: { farmId: 'f1', clientId: 'c1' } },
    }));
    await repo.findById('f1', 2n);
    expect(prisma.harvest.findFirst).toHaveBeenCalledWith({ where: { id: 2n, farmId: 'f1' }, select: { id: true, workerId: true, createdAt: true, photos: { select: { url: true } } } });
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
    expect(prisma.harvest.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1n }, data: { weightKg: 2, version: { increment: 1 } } }));
    await repo.update(1n, { weightKg: 2 }, 7);
    expect(prisma.harvest.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 1n, version: 7 } }));
    await repo.update(1n, { photos: [{ url: 'u' }] }, undefined, 2);
    expect(prisma.harvest.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { version: { increment: 1 }, photos: { create: [expect.objectContaining({ url: 'u', sortOrder: 2 })] } },
    }));
    await repo.delete('f1', 1n);
    expect(prisma.harvest.delete).toHaveBeenCalledWith({ where: { id: 1n } });
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'harvest', recordId: 1n } });
  });

  it('lists with filters, newest first by default', async () => {
    await repo.list({ farmId: 'f1' }, 10);
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', cropId: undefined, workerId: undefined, harvestDate: undefined },
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
      take: 10,
    }));
    const from = new Date('2026-11-01');
    await repo.list({ farmId: 'f1', from, cropId: 1n, workerId: 'w1' }, 5, { date: from, id: 4n });
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        farmId: 'f1', cropId: 1n, workerId: 'w1', harvestDate: { gte: from, lte: undefined },
        OR: [{ harvestDate: { lt: from } }, { harvestDate: from, id: { lt: 4n } }],
      },
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
    }));
  });

  it('pages exports oldest first after an id', async () => {
    await repo.exportPage({ farmId: 'f1' }, 100);
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      orderBy: [{ harvestDate: 'asc' }, { id: 'asc' }], take: 100,
    }));
    expect(prisma.harvest.findMany.mock.lastCall?.[0].cursor).toBeUndefined();
    await repo.exportPage({ farmId: 'f1' }, 100, 42n);
    expect(prisma.harvest.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: { id: 42n }, skip: 1 }));
  });

  it('adds up kilograms in the database, one fixed SQL fragment per grouping', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    const sqlOf = () => {
      const [strings, ...values] = (prisma.$queryRaw as unknown as { mock: { lastCall: unknown } }).mock.lastCall as [TemplateStringsArray, ...unknown[]];
      return Prisma.sql(strings, ...values);
    };
    for (const [g, text] of [
      ['crop', "'crop:' || c.id::text"],
      ['month', "to_char(h.harvest_date, 'YYYY-MM')"],
      ['grade', "ELSE 'Not graded'"],
      ['worker', "COALESCE(w.name, p.full_name, p.email, 'Unknown')"],
    ] as const) {
      await repo.reportGroups({ farmId: 'f1' }, g);
      expect(sqlOf().sql).toContain(text);
      expect(sqlOf().values).toEqual(['f1']);
    }
    await repo.reportGroups({ farmId: 'f1', cropId: 3n, workerId: 'w1', from: new Date('2026-10-01'), to: new Date('2026-10-31') }, 'crop');
    expect(sqlOf().values).toEqual(['f1', 3n, 'w1', '2026-10-01', '2026-10-31']);
    await repo.monthGroups({ farmId: 'f1', workerId: 'w1' });
    expect(sqlOf().sql).toContain('EXTRACT(MONTH FROM h.harvest_date)::int AS month');
    expect(sqlOf().sql).toContain('GROUP BY 1, 2, 3, 4, 5');
    expect(sqlOf().values).toEqual(['f1', 'w1']);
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
    months: vi.fn(async () => 'm'),
    farmRecent: vi.fn(async () => 'farm'),
  };
  const svc = s as unknown as HarvestsService;

  it('delegate to the service', async () => {
    const ctl = new HarvestsController(svc);
    expect(await ctl.create(workerCtx, base)).toBe('c');
    expect(await ctl.list(workerCtx, {})).toBe('l');
    expect(await ctl.farm(workerCtx, { days: 3 })).toBe('farm');
    expect(s.farmRecent).toHaveBeenCalledWith(workerCtx, 3);
    expect(await ctl.export(memberCtx, {})).toBe('csv');
    expect(await ctl.update(memberCtx, '1', {})).toBe('u');
    await ctl.update(memberCtx, '1', {}, '"4"');
    expect(s.update).toHaveBeenLastCalledWith(memberCtx, '1', {}, 4);
    expect(await ctl.remove(memberCtx, '1')).toBe('d');
    expect(await new HarvestReportsController(svc).harvest(memberCtx, { groupBy: 'crop' })).toBe('r');
    expect(await new HarvestReportsController(svc).harvestMonths(memberCtx)).toBe('m');
    expect(s.months).toHaveBeenCalledWith(memberCtx);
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
    expect((await check(FarmHarvestsQueryDto, { days: '3' })).instance.days).toBe(3);
    expect((await check(FarmHarvestsQueryDto, { days: '8' })).properties).toEqual(['days']);
    expect((await check(FarmHarvestsQueryDto, {})).errors).toHaveLength(0);
  });
});
