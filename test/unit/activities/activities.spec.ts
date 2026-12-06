import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PhotoSource, Prisma } from '@prisma/client';
import { decodeCursor } from '../../../src/common/utils/query.dto';
import { ActivitiesService } from '../../../src/modules/activities/activities.service';
import {
  ActivitiesRepository,
  type ActivityRecord,
} from '../../../src/modules/activities/activities.repository';
import {
  ActivitiesController,
  ReportsController,
} from '../../../src/modules/activities/activities.controllers';
import { enteredByLabel, round2, toActivityView } from '../../../src/modules/activities/activity.view';
import { csvCell, toCsv } from '../../../src/modules/activities/csv';
import {
  ActivityQueryDto,
  CreateActivityDto,
  LabourReportQueryDto,
} from '../../../src/modules/activities/dto/activity.dto';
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

const weeding = { id: 2n, name: 'Weeding', localName: 'निराई', icon: 'weeding' };
const irrigation = { id: 1n, name: 'Irrigation', localName: null, icon: null };
const okra = { id: 7n, name: 'Okra Field', crop: { id: 18n, name: 'Okra' } };
const beds = { id: 8n, name: 'Vegetable Beds', crop: null };

function record(over: Partial<ActivityRecord> = {}): ActivityRecord {
  return {
    id: 1n,
    farmId: 'f1',
    activityDate: new Date('2026-11-29T00:00:00Z'),
    description: 'Okra weeds done',
    clientId: 'client-123',
    workerId: 'w1',
    otherWorker: null,
    createdBy: null,
    latitude: '25.18' as never,
    longitude: '75.83' as never,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    updatedAt: new Date('2026-11-29T10:00:00Z'),
    worker: { id: 'w1', name: 'Ramesh' },
    enteredBy: null,
    photos: [{ id: 1n, activityId: 1n, url: 'https://p/1.jpg', source: PhotoSource.SUPABASE, caption: null, sortOrder: 0, createdAt: new Date() }],
    lines: [
      { id: 10n, activityId: 1n, activityTypeId: 2n, zoneId: 7n, workerCount: 2, hoursEach: '3' as never, notes: null, sortOrder: 0, activityType: weeding, zone: okra },
      { id: 11n, activityId: 1n, activityTypeId: 1n, zoneId: null, workerCount: 1, hoursEach: '1.5' as never, notes: '=SUM(A1)', sortOrder: 1, activityType: irrigation, zone: null },
    ],
    ...over,
  } as ActivityRecord;
}

function repoMock() {
  return {
    create: vi.fn(async (_input: unknown) => record()),
    findByClientId: vi.fn(async () => null as ActivityRecord | null),
    existingActivityTypeIds: vi.fn(async (_f: string, ids: bigint[]) => ids),
    existingZoneIds: vi.fn(async (_f: string, ids: bigint[]) => ids),
    workerInFarm: vi.fn(async () => true),
    list: vi.fn(async () => [record()]),
    exportPage: vi.fn(async (): Promise<ActivityRecord[]> => []),
    count: vi.fn(async () => 4),
    labourGroups: vi.fn(async (): Promise<{ key: string; label: string; labourHours: number; lineCount: number; entryCount: number }[]> => []),
    findById: vi.fn(async (): Promise<{ id: bigint; workerId: string | null; createdAt: Date } | null> => ({ id: 1n, workerId: 'w1', createdAt: new Date() })),
    delete: vi.fn(async () => ({})),
    update: vi.fn(async (_id: bigint, _data: unknown) => record()),
    contents: vi.fn(async (): Promise<{ description: string | null; _count: { lines: number; photos: number } } | null> => ({
      description: 'x', _count: { lines: 1, photos: 0 },
    })),
  };
}

describe('ActivitiesService.remove', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: ActivitiesService;
  beforeEach(() => {
    repo = repoMock();
    svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
  });

  it('members delete any entry on the farm; a missing one is 404', async () => {
    repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w9', createdAt: new Date('2020-01-01') });
    expect(await svc.remove(memberCtx, '1')).toBeUndefined();
    expect(repo.findById).toHaveBeenCalledWith('f1', 1n);
    expect(repo.delete).toHaveBeenCalledWith('f1', 1n);
    repo.findById.mockResolvedValueOnce(null);
    await expect(svc.remove(memberCtx, '2')).rejects.toThrow('Work entry not found');
  });

  it('a worker deletes only their own entry, for 24 hours after saving', async () => {
    expect(await svc.remove(workerCtx, '1')).toBeUndefined();
    repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w2', createdAt: new Date() });
    await expect(svc.remove(workerCtx, '1')).rejects.toThrow('only your own entries');
    repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w1', createdAt: new Date(Date.now() - 25 * 3600_000) });
    await expect(svc.remove(workerCtx, '1')).rejects.toThrow('for 24 hours');
    expect(repo.delete).toHaveBeenCalledTimes(1);
  });
});

const line = (over = {}) => ({ activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3, ...over });

describe('ActivitiesService.create', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: ActivitiesService;
  beforeEach(() => {
    repo = repoMock();
    svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
  });

  it('needs a description or at least one line', async () => {
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', description: '   ' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', lines: [] })).rejects.toThrow(
      'Add a description, a photo or at least one line of work',
    );
  });

  it('a photo update (photos only) is accepted', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const url = 'https://s.co/storage/v1/object/public/farm-photos/f1/activities/2026-12/a.jpg';
    await svc.create(workerCtx, { activityDate: '2026-11-29', photos: [{ url, caption: 'Okra Field' }] });
    expect(repo.create.mock.calls[0][0]).toMatchObject({ description: undefined, lines: [], photos: [{ url, caption: 'Okra Field', source: 'SUPABASE' }] });
  });

  it('records a worker entry as that worker, with lines and photos', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    const view = await svc.create(workerCtx, {
      activityDate: '2026-11-29',
      description: ' Okra weeds done ',
      clientId: 'client-123',
      latitude: 25.18,
      longitude: 75.83,
      lines: [line({ notes: ' row 3 ' }), line({ activityTypeId: '1', zoneId: undefined, workerCount: undefined, hoursEach: 1.5, notes: '  ' })],
      photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: PhotoSource.SUPABASE }],
    });
    const input = repo.create.mock.calls[0][0];
    expect(input).toEqual({
      farmId: 'f1',
      activityDate: new Date('2026-11-29'),
      description: 'Okra weeds done',
      clientId: 'client-123',
      workerId: 'w1',
      otherWorker: undefined,
      createdBy: undefined,
      latitude: 25.18,
      longitude: 75.83,
      lines: [
        { activityTypeId: 2n, zoneId: 7n, workerCount: 2, hoursEach: 3, notes: 'row 3' },
        { activityTypeId: 1n, zoneId: undefined, workerCount: 1, hoursEach: 1.5, notes: undefined },
      ],
      photos: [{ url: 'https://s.co/storage/v1/object/public/farm-photos/f1/1.jpg', source: PhotoSource.SUPABASE, takenAt: null, latitude: null, longitude: null }],
    });
    expect(repo.existingActivityTypeIds).toHaveBeenCalledWith('f1', [2n, 1n]);
    expect(repo.existingZoneIds).toHaveBeenCalledWith('f1', [7n]);
    expect(view.labourHours).toBe(7.5);
  });

  it('records a member entry as the member (description only, like the web app)', async () => {
    await svc.create(memberCtx, { activityDate: '2026-11-28', description: 'Mulched guava beds' });
    expect(repo.create.mock.calls[0][0]).toEqual(expect.objectContaining({
      workerId: undefined, createdBy: 'u1', lines: [], photos: [],
    }));
    expect(repo.existingActivityTypeIds).not.toHaveBeenCalled();
    expect(repo.existingZoneIds).not.toHaveBeenCalled();
  });

  it('a member can record work for a worker on the farm', async () => {
    await svc.create(memberCtx, { activityDate: '2026-11-28', workerId: '0b8e3c1e-1111-4a4a-8a8a-222222222222', lines: [line()] });
    expect(repo.workerInFarm).toHaveBeenCalledWith('f1', '0b8e3c1e-1111-4a4a-8a8a-222222222222');
    expect(repo.create.mock.calls[0][0]).toEqual(expect.objectContaining({ workerId: '0b8e3c1e-1111-4a4a-8a8a-222222222222', createdBy: 'u1' }));
  });

  it('rejects a worker from another farm; a worker cannot record work as someone else', async () => {
    repo.workerInFarm.mockResolvedValueOnce(false);
    await expect(svc.create(memberCtx, { activityDate: '2026-11-28', workerId: 'other', lines: [line()] })).rejects.toThrow('Unknown worker');
    expect(repo.create).not.toHaveBeenCalled();
    await svc.create(workerCtx, { activityDate: '2026-11-28', workerId: 'someone-else', lines: [line()] });
    expect(repo.workerInFarm).toHaveBeenCalledTimes(1);
    expect(repo.create.mock.calls[0][0]).toEqual(expect.objectContaining({ workerId: 'w1' }));
  });

  it('a member can record work by a temporary hire ("Other"); workers cannot', async () => {
    await svc.create(memberCtx, { activityDate: '2026-11-28', otherWorker: ' Day labourers ', lines: [line()] });
    expect(repo.create.mock.calls[0][0]).toEqual(expect.objectContaining({ workerId: undefined, otherWorker: 'Day labourers', createdBy: 'u1' }));
    await svc.create(workerCtx, { activityDate: '2026-11-28', otherWorker: 'Someone', lines: [line()] });
    expect(repo.create.mock.calls[1][0]).toEqual(expect.objectContaining({ workerId: 'w1', otherWorker: undefined }));
    await expect(
      svc.create(memberCtx, { activityDate: '2026-11-28', otherWorker: 'X', workerId: '0b8e3c1e-1111-4a4a-8a8a-222222222222', lines: [line()] }),
    ).rejects.toThrow('not both');
  });

  it('skips the zone check when no line has a zone', async () => {
    await svc.create(workerCtx, { activityDate: '2026-11-29', lines: [line({ zoneId: undefined })] });
    expect(repo.existingZoneIds).not.toHaveBeenCalled();
  });

  it('rejects activity types or zones from another farm', async () => {
    repo.existingActivityTypeIds.mockResolvedValueOnce([]);
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', lines: [line()] })).rejects.toThrow(
      'Unknown activity type',
    );
    repo.existingZoneIds.mockResolvedValueOnce([]);
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', lines: [line()] })).rejects.toThrow(
      'Unknown zone',
    );
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('returns the saved entry when an offline retry repeats a clientId', async () => {
    repo.findByClientId.mockResolvedValueOnce(record({ id: 99n }));
    const view = await svc.create(workerCtx, { activityDate: '2026-11-29', clientId: 'client-123', lines: [line()] });
    expect(view.id).toBe(99n);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('handles two copies arriving at once (unique clash → saved copy)', async () => {
    const clash = Object.assign(new Error('dup'), { code: 'P2002' });
    repo.create.mockRejectedValueOnce(clash);
    repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(record({ id: 5n }));
    expect((await svc.create(workerCtx, { activityDate: '2026-11-29', clientId: 'client-123', lines: [line()] })).id).toBe(5n);
  });

  it('re-throws other failures', async () => {
    repo.create.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', lines: [line()] })).rejects.toThrow('db down');
    const clash = Object.assign(new Error('dup'), { code: 'P2002' });
    repo.create.mockRejectedValueOnce(clash);
    await expect(svc.create(workerCtx, { activityDate: '2026-11-29', lines: [line()] })).rejects.toBe(clash);
    repo.create.mockRejectedValueOnce(clash);
    repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await expect(
      svc.create(workerCtx, { activityDate: '2026-11-29', clientId: 'client-123', lines: [line()] }),
    ).rejects.toBe(clash);
  });
});

describe('ActivitiesService.update', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: ActivitiesService;
  beforeEach(() => {
    repo = repoMock();
    svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
  });

  it('changes the date and description and replaces the lines', async () => {
    const view = await svc.update(memberCtx, '1', {
      activityDate: '2026-11-30',
      description: '  done ',
      lines: [{ activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 2, notes: ' wet ' }, { activityTypeId: '1', hoursEach: 1 }],
    });
    expect(repo.update).toHaveBeenCalledWith(1n, {
      activityDate: new Date('2026-11-30'),
      description: 'done',
      lines: [
        { activityTypeId: 2n, zoneId: 7n, workerCount: 3, hoursEach: 2, notes: 'wet' },
        { activityTypeId: 1n, zoneId: undefined, workerCount: 1, hoursEach: 1, notes: undefined },
      ],
    }, undefined);
    expect(view.id).toBe(1n);
    expect(repo.contents).not.toHaveBeenCalled();
  });

  it('sends only what changed', async () => {
    await svc.update(memberCtx, '1', {});
    expect(repo.update).toHaveBeenCalledWith(1n, { activityDate: undefined, description: undefined, lines: undefined }, undefined);
  });

  it('with If-Match, saves only over the version the phone saw; else 409 EDIT_CONFLICT', async () => {
    await svc.update(memberCtx, '1', { description: 'x' }, 3);
    expect(repo.update).toHaveBeenLastCalledWith(1n, { activityDate: undefined, description: 'x', lines: undefined }, 3);
    repo.update.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'P2025' }));
    await expect(svc.update(memberCtx, '1', { description: 'y' }, 3)).rejects.toMatchObject({ status: 409 });
  });

  it('404 for a missing entry; workers only their own, within 24 hours', async () => {
    repo.findById.mockResolvedValueOnce(null);
    await expect(svc.update(memberCtx, '9', {})).rejects.toBeInstanceOf(NotFoundException);
    repo.findById.mockResolvedValueOnce({ id: 1n, workerId: 'w2', createdAt: new Date() });
    await expect(svc.update(workerCtx, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("refuses another farm's work types or fields", async () => {
    repo.existingZoneIds.mockResolvedValueOnce([]);
    await expect(svc.update(memberCtx, '1', { lines: [{ activityTypeId: '2', zoneId: '99', hoursEach: 1 }] })).rejects.toThrow('Unknown zone');
  });

  it('never leaves an entry with no description, line or photo', async () => {
    const empty = 'Add a description, a photo or at least one line of work';
    // Clearing the description of an entry with no lines and no photos.
    repo.contents.mockResolvedValueOnce({ description: 'x', _count: { lines: 0, photos: 0 } });
    await expect(svc.update(memberCtx, '1', { description: null })).rejects.toThrow(empty);
    // Removing the lines of an entry with no description.
    repo.contents.mockResolvedValueOnce({ description: null, _count: { lines: 2, photos: 0 } });
    await expect(svc.update(memberCtx, '1', { lines: [] })).rejects.toThrow(empty);
    repo.contents.mockResolvedValueOnce(null);
    await expect(svc.update(memberCtx, '1', { description: '  ', lines: [] })).rejects.toThrow(empty);
    repo.contents.mockResolvedValueOnce(null);
    await expect(svc.update(memberCtx, '1', { description: null })).rejects.toThrow(empty);
    // Fine when something stays: lines, the old description, a new one, or photos.
    repo.contents.mockResolvedValueOnce({ description: null, _count: { lines: 1, photos: 0 } });
    await svc.update(memberCtx, '1', { description: null });
    repo.contents.mockResolvedValueOnce({ description: 'kept', _count: { lines: 1, photos: 0 } });
    await svc.update(memberCtx, '1', { lines: [] });
    repo.contents.mockResolvedValueOnce({ description: null, _count: { lines: 1, photos: 0 } });
    await svc.update(memberCtx, '1', { description: 'new', lines: [] });
    repo.contents.mockResolvedValueOnce({ description: null, _count: { lines: 0, photos: 2 } });
    await svc.update(memberCtx, '1', { description: null, lines: [] });
    expect(repo.update).toHaveBeenCalledTimes(4);
  });
});

describe('ActivitiesService.list', () => {
  it('workers only see their own entries, whatever they ask for', async () => {
    const repo = repoMock();
    const svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
    await svc.list(workerCtx, { workerId: 'someone-else', limit: 5 });
    expect(repo.list).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }), 5, undefined);
  });

  it('members can filter by date, zone, activity type and worker', async () => {
    const repo = repoMock();
    const svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
    const views = await svc.list(memberCtx, {
      from: '2026-11-01', to: '2026-11-30', zoneId: '7', activityTypeId: '2', workerId: 'w9',
    });
    expect(repo.list).toHaveBeenCalledWith({
      farmId: 'f1',
      from: new Date('2026-11-01'),
      to: new Date('2026-11-30'),
      zoneId: 7n,
      activityTypeId: 2n,
      workerId: 'w9',
    }, 50, undefined);
    expect((views as { enteredByLabel: string }[])[0].enteredByLabel).toBe('Ramesh');
  });

  it('pages with a cursor when asked (one extra row tells there is more)', async () => {
    const repo = repoMock();
    const svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
    repo.list.mockResolvedValueOnce([record({ id: 5n }), record({ id: 4n }), record({ id: 3n })]);
    const first = (await svc.list(memberCtx, { limit: 2, paged: true })) as { data: { id: bigint }[]; nextCursor: string };
    expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), 3, undefined);
    expect(first.data.map((a) => a.id)).toEqual([5n, 4n]);
    expect(decodeCursor(first.nextCursor)).toEqual({ date: new Date('2026-11-29'), id: 4n });

    repo.list.mockResolvedValueOnce([record({ id: 3n })]);
    const last = await svc.list(memberCtx, { limit: 2, paged: true, cursor: first.nextCursor });
    expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), 3, { date: new Date('2026-11-29'), id: 4n });
    expect(last).toEqual({ data: [expect.objectContaining({ id: 3n })], nextCursor: null });
  });
});

describe('ActivitiesService.labourReport', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: ActivitiesService;
  beforeEach(() => {
    repo = repoMock();
    svc = new ActivitiesService(repo as unknown as ActivitiesRepository);
  });

  it('uses the database sums, biggest first (ties by name), with totals', async () => {
    repo.labourGroups.mockResolvedValueOnce([
      { key: 'zone:none', label: 'No zone', labourHours: 2, lineCount: 2, entryCount: 2 },
      { key: 'zone:7', label: 'Okra Field', labourHours: 7.004, lineCount: 2, entryCount: 2 },
      { key: 'zone:9', label: 'Arbour', labourHours: 2, lineCount: 1, entryCount: 1 },
      { key: 'zone:8', label: 'Vegetable Beds', labourHours: '6' as never, lineCount: '1' as never, entryCount: 1 },
    ]);
    const r = await svc.labourReport(memberCtx, { groupBy: 'zone', from: '2026-10-01', to: '2026-11-30' });
    expect(r.totals).toEqual({ labourHours: 17, lineCount: 6, entryCount: 4 });
    expect(r.from).toBe('2026-10-01');
    expect(r.groups).toEqual([
      { key: 'zone:7', label: 'Okra Field', labourHours: 7, lineCount: 2, entryCount: 2 },
      { key: 'zone:8', label: 'Vegetable Beds', labourHours: 6, lineCount: 1, entryCount: 1 },
      { key: 'zone:9', label: 'Arbour', labourHours: 2, lineCount: 1, entryCount: 1 },
      { key: 'zone:none', label: 'No zone', labourHours: 2, lineCount: 2, entryCount: 2 },
    ]);
    const filter = { farmId: 'f1', from: new Date('2026-10-01'), to: new Date('2026-11-30'), zoneId: undefined, activityTypeId: undefined, workerId: undefined };
    expect(repo.labourGroups).toHaveBeenCalledWith(filter, 'zone');
    expect(repo.count).toHaveBeenCalledWith(filter);
  });

  it('an empty period is all zeros; workers only count their own', async () => {
    const r = await svc.labourReport(workerCtx, { groupBy: 'month' });
    expect(r).toEqual({ groupBy: 'month', from: null, to: null, totals: { labourHours: 0, lineCount: 0, entryCount: 4 }, groups: [] });
    expect(repo.labourGroups).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }), 'month');
  });
});

describe('ActivitiesService.exportCsv', () => {
  it('one row per line, a row for line-less entries, formulas defused', async () => {
    const repo = repoMock();
    repo.exportPage.mockResolvedValueOnce([
      record(),
      record({ id: 2n, lines: [], latitude: null, longitude: null, description: 'Mulched, "guava" beds', photos: [] }),
    ]);
    const csv = await new ActivitiesService(repo as unknown as ActivitiesRepository).exportCsv(memberCtx, {});
    expect(repo.exportPage).toHaveBeenCalledWith(expect.objectContaining({ farmId: 'f1' }), 2000, undefined);
    const rows = csv.trim().split('\r\n');
    expect(rows[0]).toBe(
      'Date,Entered by,Activity,Zone,Crop,Workers,Hours each,Labour hours,Line notes,Description,Photos,Latitude,Longitude',
    );
    expect(rows[1]).toBe('2026-11-29,Ramesh,Weeding,Okra Field,Okra,2,3,6,,Okra weeds done,1,25.18,75.83');
    expect(rows[2]).toBe("2026-11-29,Ramesh,Irrigation,,,1,1.5,1.5,'=SUM(A1),Okra weeds done,1,25.18,75.83");
    expect(rows[3]).toBe('2026-11-29,Ramesh,,,,,,,,"Mulched, ""guava"" beds",0,,');
  });
});

describe('view + csv helpers', () => {
  it('round2 and enteredByLabel', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(enteredByLabel(record())).toBe('Ramesh');
    expect(enteredByLabel(record({ worker: null, enteredBy: { id: 'u', fullName: 'Gagan', email: 'g@x' } }))).toBe('Gagan');
    expect(enteredByLabel(record({ worker: null, enteredBy: { id: 'u', fullName: null, email: 'g@x' } }))).toBe('g@x');
    expect(enteredByLabel(record({ worker: null, enteredBy: { id: 'u', fullName: null, email: null } }))).toBe('Unknown');
    expect(enteredByLabel(record({ worker: null, enteredBy: null }))).toBe('Unknown');
    expect(enteredByLabel(record({ worker: null, otherWorker: 'Day labourers', enteredBy: { id: 'u', fullName: 'Gagan', email: 'g@x' } }))).toBe('Day labourers');
  });

  it('toActivityView converts decimals and keeps the web-app fields', () => {
    const v = toActivityView(record());
    expect(v).toEqual(expect.objectContaining({
      activityDate: new Date('2026-11-29T00:00:00Z'),
      description: 'Okra weeds done',
      photos: [{ url: 'https://p/1.jpg', caption: null }],
      latitude: 25.18,
      longitude: 75.83,
      labourHours: 7.5,
    }));
    expect(v.lines[0]).toEqual(expect.objectContaining({ hoursEach: 3, labourHours: 6, zone: okra }));
    const none = toActivityView(record({ latitude: null, longitude: undefined as never }));
    expect([none.latitude, none.longitude]).toEqual([null, null]);
  });

  it('csvCell quotes and defuses', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(-2)).toBe('-2'); // numbers are never formulas
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(toCsv([['a', 1], ['b', null]])).toBe('a,1\r\nb,\r\n');
  });
});

describe('ActivitiesRepository', () => {
  it('fixes an entry in one statement, replacing its lines', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.update(5n, { description: null, lines: [{ activityTypeId: 2n, workerCount: 1, hoursEach: 2 }] });
    expect(prisma.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 5n },
      data: {
        activityDate: undefined,
        description: null,
        lines: { deleteMany: {}, create: [{ activityTypeId: 2n, workerCount: 1, hoursEach: 2, sortOrder: 0 }] },
        version: { increment: 1 },
      },
    }));
    await repo.update(5n, { description: 'x' }, 4);
    expect(prisma.activity.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 5n, version: 4 } }));
    await repo.update(5n, { activityDate: new Date('2026-01-01') });
    expect(prisma.activity.update.mock.calls[1][0].data.lines).toBeUndefined();
    await repo.contents(5n);
    expect(prisma.activity.findUnique).toHaveBeenCalledWith({
      where: { id: 5n },
      select: { description: true, _count: { select: { lines: true, photos: true } } },
    });
  });

  it('creates entries with ordered lines and photos', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.create({
      farmId: 'f1', activityDate: new Date('2026-11-29'), lines: [
        { activityTypeId: 2n, workerCount: 2, hoursEach: 3 },
        { activityTypeId: 1n, zoneId: 7n, workerCount: 1, hoursEach: 1 },
      ],
      photos: [{ url: 'u1' }, { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c' }],
    });
    const data = prisma.activity.create.mock.calls[0][0].data;
    expect(data.lines.create.map((l: { sortOrder: number }) => l.sortOrder)).toEqual([0, 1]);
    expect(data.photos.create).toEqual([
      { url: 'u1', source: PhotoSource.EXTERNAL, caption: undefined, sortOrder: 0, takenAt: null, latitude: null, longitude: null },
      { url: 'u2', source: PhotoSource.SUPABASE, caption: 'c', sortOrder: 1, takenAt: null, latitude: null, longitude: null },
    ]);
  });

  it('looks entries up by clientId and checks references in the farm', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.findByClientId('f1', 'c-1');
    expect(prisma.activity.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId_clientId: { farmId: 'f1', clientId: 'c-1' } },
    }));
    prisma.activityType.findMany.mockResolvedValueOnce([{ id: 2n }]);
    expect(await repo.existingActivityTypeIds('f1', [2n, 3n])).toEqual([2n]);
    expect(prisma.activityType.findMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', id: { in: [2n, 3n] } }, select: { id: true },
    });
    prisma.zone.findMany.mockResolvedValueOnce([{ id: 7n }]);
    expect(await repo.existingZoneIds('f1', [7n])).toEqual([7n]);
    prisma.worker.findFirst.mockResolvedValueOnce({ id: 'w1' }).mockResolvedValueOnce(null);
    expect(await repo.workerInFarm('f1', 'w1')).toBe(true);
    expect(await repo.workerInFarm('f1', 'w9')).toBe(false);
    expect(prisma.worker.findFirst).toHaveBeenCalledWith({ where: { id: 'w1', farmId: 'f1' }, select: { id: true } });
  });

  it('finds one entry in the farm and deletes it', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.findById('f1', 3n);
    expect(prisma.activity.findFirst).toHaveBeenCalledWith({ where: { id: 3n, farmId: 'f1' }, select: { id: true, workerId: true, createdAt: true } });
    await repo.delete('f1', 3n);
    expect(prisma.activity.delete).toHaveBeenCalledWith({ where: { id: 3n } });
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'activity', recordId: 3n } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('builds list filters', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.list({ farmId: 'f1' }, 10);
    expect(prisma.activity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', workerId: undefined, activityDate: undefined, lines: undefined },
      orderBy: [{ activityDate: 'desc' }, { id: 'desc' }],
      take: 10,
    }));
    const from = new Date('2026-11-01');
    await repo.list({ farmId: 'f1', from, zoneId: 7n, activityTypeId: 2n, workerId: 'w1' }, 5, { date: from, id: 9n });
    expect(prisma.activity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        farmId: 'f1', workerId: 'w1',
        activityDate: { gte: from, lte: undefined },
        lines: { some: { zoneId: 7n, activityTypeId: 2n } },
        OR: [{ activityDate: { lt: from } }, { activityDate: from, id: { lt: 9n } }],
      },
      orderBy: [{ activityDate: 'desc' }, { id: 'desc' }],
    }));
    const to = new Date('2026-11-30');
    await repo.list({ farmId: 'f1', to }, 5);
    expect(prisma.activity.findMany.mock.calls[2][0].where.activityDate).toEqual({ gte: undefined, lte: to });
  });

  it('pages exports oldest first after an id, and counts entries', async () => {
    const prisma = mockPrisma();
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    await repo.exportPage({ farmId: 'f1' }, 100);
    expect(prisma.activity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      orderBy: [{ activityDate: 'asc' }, { id: 'asc' }], take: 100,
    }));
    expect(prisma.activity.findMany.mock.calls[0][0].cursor).toBeUndefined();
    await repo.exportPage({ farmId: 'f1' }, 100, 42n);
    expect(prisma.activity.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: { id: 42n }, skip: 1 }));
    await repo.count({ farmId: 'f1' });
    expect(prisma.activity.count).toHaveBeenCalledWith({ where: expect.objectContaining({ farmId: 'f1' }) });
  });

  it('adds up labour in the database, one fixed SQL fragment per grouping', async () => {
    const prisma = mockPrisma();
    prisma.$queryRaw.mockResolvedValue([]);
    const repo = new ActivitiesRepository(prisma as unknown as PrismaService);
    const sqlOf = () => {
      const [strings, ...values] = (prisma.$queryRaw as unknown as { mock: { lastCall: unknown } }).mock.lastCall as [TemplateStringsArray, ...unknown[]];
      return Prisma.sql(strings, ...values);
    };
    await repo.labourGroups({ farmId: 'f1' }, 'zone');
    expect(sqlOf().sql).toContain("'zone:' || COALESCE(z.id::text, 'none')");
    expect(sqlOf().sql).toContain('SUM(l.worker_count * l.hours_each)');
    // One group per key: grouping by the label too split "Ramu" / "ramu" into two groups with the same key.
    expect(sqlOf().sql).toMatch(/GROUP BY 1\s*$/);
    expect(sqlOf().sql).toContain("MIN(COALESCE(z.name, 'No zone'))");
    expect(sqlOf().values).toEqual(['f1']);
    for (const [g, text] of [
      ['crop', "COALESCE(c.name, 'No crop')"],
      ['activityType', "'type:' || t.id::text"],
      ['worker', "COALESCE(w.name, trim(a.other_worker), p.full_name, p.email, 'Unknown')"],
      ['month', "to_char(a.activity_date, 'YYYY-MM')"],
    ] as const) {
      await repo.labourGroups({ farmId: 'f1' }, g);
      expect(sqlOf().sql).toContain(text);
    }
    await repo.labourGroups({ farmId: 'f1', workerId: 'w1', from: new Date('2026-10-01'), to: new Date('2026-10-31') }, 'zone');
    expect(sqlOf().values).toEqual(['f1', 'w1', '2026-10-01', '2026-10-31']);
    expect(sqlOf().sql).toMatch(/a\.activity_date >= (\$3|\?)::date/);
  });
});

describe('activities controllers', () => {
  it('delegate to the service with the guarded farm', async () => {
    const svc = {
      create: vi.fn(async () => 'created'),
      list: vi.fn(async () => 'list'),
      exportCsv: vi.fn(async () => 'csv'),
      labourReport: vi.fn(async () => 'report'),
      remove: vi.fn(async () => 'deleted'),
      update: vi.fn(async () => 'updated'),
    };
    const ctl = new ActivitiesController(svc as unknown as ActivitiesService);
    expect(await ctl.update(workerCtx, '1', { description: 'x' })).toBe('updated');
    expect(svc.update).toHaveBeenCalledWith(workerCtx, '1', { description: 'x' }, undefined);
    await ctl.update(workerCtx, '1', { description: 'x' }, 'W/"3"');
    expect(svc.update).toHaveBeenLastCalledWith(workerCtx, '1', { description: 'x' }, 3);
    expect(await ctl.create(workerCtx, { activityDate: '2026-11-29' })).toBe('created');
    expect(await ctl.list(workerCtx, {})).toBe('list');
    expect(await ctl.export(memberCtx, {})).toBe('csv');
    expect(await ctl.remove(workerCtx, '1')).toBe('deleted');
    expect(await new ReportsController(svc as unknown as ActivitiesService).labour(memberCtx, { groupBy: 'zone' })).toBe('report');
  });
});

describe('activity DTOs', () => {
  it('accepts the worker-app shape (numeric ids too)', async () => {
    const { errors, instance } = await check(CreateActivityDto, {
      activityDate: '2026-11-29',
      clientId: 'k1-abcdef_42',
      latitude: 25.18,
      longitude: 75.83,
      lines: [{ activityTypeId: 2, zoneId: '7', workerCount: 2, hoursEach: 3.5, notes: 'x' }],
      photos: [{ url: 'https://proj.supabase.co/storage/v1/object/public/farm-photos/a.jpg', source: 'SUPABASE' }],
    });
    expect(errors).toHaveLength(0);
    expect(instance.lines?.[0].activityTypeId).toBe('2');
  });

  it('accepts the existing web-app shape', async () => {
    const { errors } = await check(CreateActivityDto, {
      activityDate: '2026-11-28', description: 'Mulched', photos: [{ url: 'http://localhost:3000/p.jpg' }],
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects bad values', async () => {
    const { properties } = await check(CreateActivityDto, {
      activityDate: 'yesterday', clientId: 'x', latitude: 200, longitude: -200,
      lines: [{ activityTypeId: 'two', hoursEach: 30 }], otherWorker: 'x'.repeat(61),
    });
    expect(properties.sort()).toEqual(['activityDate', 'clientId', 'latitude', 'lines', 'longitude', 'otherWorker']);
  });

  it('query and report params', async () => {
    expect((await check(ActivityQueryDto, { limit: '20', zoneId: '7', activityTypeId: '2', workerId: '4ae9c286-f850-4c62-9706-1f0c3ab0935c', from: '2026-11-01', to: '2026-11-30' })).errors).toHaveLength(0);
    expect((await check(ActivityQueryDto, { limit: '0', zoneId: 'x', workerId: 'w' })).properties.sort()).toEqual(['limit', 'workerId', 'zoneId']);
    expect((await check(LabourReportQueryDto, { groupBy: 'zone' })).errors).toHaveLength(0);
    expect((await check(LabourReportQueryDto, { groupBy: 'colour' })).properties).toEqual(['groupBy']);
  });
});
