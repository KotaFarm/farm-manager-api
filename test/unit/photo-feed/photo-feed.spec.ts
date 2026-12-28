import { BadRequestException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import { PhotoFeedController } from '../../../src/modules/photo-feed/photo-feed.controller';
import { PhotoFeedRepository } from '../../../src/modules/photo-feed/photo-feed.repository';
import { FEED_LIMIT, PhotoFeedService } from '../../../src/modules/photo-feed/photo-feed.service';
import type { PhotoLabelsService } from '../../../src/modules/photo-feed/photo-labels.service';
import { check } from '../../helpers/validate';
import { PhotoFeedQueryDto } from '../../../src/modules/photo-feed/dto/photo-feed.dto';
import { mockPrisma } from '../../helpers/mocks';
import { NOT_VOICE } from '../../../src/common/utils/videos';

const owner: FarmContext = { farmId: 'f1', role: 'owner', permissions: ['field:read'], principal: { kind: 'member', userId: 'u1', email: 'o@x.y' } };
const worker: FarmContext = { farmId: 'f1', role: 'worker', permissions: ['field:write'], principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' } };
const t = (s: string) => new Date(s);
const nobody = { worker: null, enteredBy: null };

const workPhoto = (over: object = {}) => ({
  id: 1n, url: 'https://s/w.jpg', caption: null, takenAt: null, latitude: null, longitude: null, createdAt: t('2026-12-01T10:00:00Z'),
  activity: {
    id: 11n, activityDate: t('2026-12-01'), description: 'Soil dry', worker: { name: 'Ramesh' }, enteredBy: null,
    lines: [
      { zone: { name: 'Okra Field' }, activityType: { name: 'Weeding' } },
      { zone: { name: 'Okra Field' }, activityType: { name: 'Watering' } },
      { zone: null, activityType: { name: 'Weeding' } },
    ],
  },
  ...over,
});
const harvestPhoto = { id: 2n, url: 'https://s/h.jpg', caption: 'Basket', takenAt: null, latitude: null, longitude: null, createdAt: t('2026-12-02T09:00:00Z'), harvest: { id: 22n, harvestDate: t('2026-12-02'), notes: null, weightKg: '2.50', crop: { name: 'Okra' }, worker: null, enteredBy: { fullName: 'Gagan', email: 'g@x' } } };
const plantingPhoto = { id: 3n, url: 'https://s/p.jpg', caption: null, takenAt: null, latitude: null, longitude: null, createdAt: t('2026-12-01T12:00:00Z'), planting: { id: 33n, sowDate: t('2026-12-01'), notes: 'Rows 1-4', crop: { name: 'Guava' }, zone: { name: 'North' }, ...nobody }, treeCheck: null };
const treePhoto = { id: 4n, url: 'https://s/t.jpg', caption: null, takenAt: null, latitude: null, longitude: null, createdAt: t('2026-11-30T12:00:00Z'), planting: null, treeCheck: { id: 44n, checkDate: t('2026-11-30'), notes: null, tree: { tag: 'S-001', crop: { name: 'Mango' } }, worker: null, enteredBy: { fullName: null, email: 'm@x' } } };
const orphan = { id: 5n, url: 'https://s/o.jpg', caption: null, takenAt: null, latitude: null, longitude: null, createdAt: t('2026-11-30T12:00:00Z'), planting: null, treeCheck: null };

function repoMock() {
  return {
    workPhotos: vi.fn(async (..._a: unknown[]) => [workPhoto(), workPhoto({ id: 6n, caption: 'Back corner', activity: { ...workPhoto().activity, lines: [], description: null } })]),
    harvestPhotos: vi.fn(async (..._a: unknown[]) => [harvestPhoto]),
    recordPhotos: vi.fn(async (..._a: unknown[]) => [plantingPhoto, treePhoto, orphan]),
  };
}

const NO_LABELS = { crop: null, cropBy: null, places: [], starred: false };
const labels = {
  decorate: vi.fn(async (_farm: string, items: object[]) => items.map((i) => ({ ...i, ...NO_LABELS }))),
  find: vi.fn(),
};

describe('PhotoFeedService', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: PhotoFeedService;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(t('2026-12-02T15:00:00Z'));
    repo = repoMock();
    svc = new PhotoFeedService(repo as unknown as PhotoFeedRepository, labels as unknown as PhotoLabelsService);
  });
  afterEach(() => vi.useRealTimers());

  it('mixes every kind, newest day first, with who, what and where', async () => {
    const out = await svc.feed(owner, {});
    expect(out.from).toBe('2026-11-03');
    expect(out.to).toBe('2026-12-02');
    expect(out.more).toBe(false);
    expect(out.items.map((i) => i.id)).toEqual(['harvest:2', 'planting:3', 'work:1', 'work:6', 'tree:4']);
    expect(out.items[0]).toMatchObject({ kind: 'harvest', title: 'Okra · 2.5 kg', by: 'Gagan', where: null, caption: 'Basket', entryId: '22', date: '2026-12-02' });
    expect(out.items[1]).toMatchObject({ title: 'Guava planting', where: 'North', by: 'Unknown', note: 'Rows 1-4' });
    expect(out.items[2]).toMatchObject({ title: 'Weeding, Watering', where: 'Okra Field', by: 'Ramesh', note: 'Soil dry' });
    expect(out.items[3]).toMatchObject({ title: 'Photo update', where: 'Back corner', note: null });
    expect(out.items[4]).toMatchObject({ title: 'Tree S-001 · Mango', by: 'm@x' });
    const f = repo.workPhotos.mock.calls[0][0];
    expect(f).toEqual({ farmId: 'f1', from: t('2026-11-03T00:00:00Z'), to: t('2026-12-02T00:00:00Z'), zoneId: undefined, workerId: undefined });
    expect(repo.recordPhotos).toHaveBeenCalledWith(f, FEED_LIMIT + 1, { planting: true, tree: true });
  });

  it('every photo in the feed carries its labels', async () => {
    const out = await svc.feed(owner, { kind: 'harvest' });
    expect(labels.decorate).toHaveBeenLastCalledWith('f1', [expect.objectContaining({ id: 'harvest:2' })]);
    expect(out.items[0]).toMatchObject(NO_LABELS);
  });

  it('search: the matches in their order, with details and labels; one deleted meanwhile is left out', async () => {
    const okra = { ...NO_LABELS, crop: { id: '5', name: 'Okra', localName: null } };
    const rows = [{ kind: 'record', photoId: 4n }, { kind: 'work', photoId: 1n }, { kind: 'work', photoId: 99n }, { kind: 'harvest', photoId: 2n }];
    labels.find.mockResolvedValueOnce({ rows, total: 4, nextCursor: 'abc', labels: () => okra });
    const byIds = vi.fn(async () => [[workPhoto()], [harvestPhoto], [treePhoto]]);
    svc = new PhotoFeedService({ byIds } as unknown as PhotoFeedRepository, labels as unknown as PhotoLabelsService);
    const out = await svc.search(owner, { q: 'okra' });
    expect(labels.find).toHaveBeenCalledWith('f1', { q: 'okra' });
    expect(byIds).toHaveBeenCalledWith('f1', { work: [1n, 99n], harvest: [2n], record: [4n] });
    expect(out.items.map((i) => i.id)).toEqual(['tree:4', 'work:1', 'harvest:2']);
    expect(out.items[1]).toMatchObject({ title: 'Weeding, Watering', ...okra });
    expect(out).toMatchObject({ total: 4, nextCursor: 'abc' });
  });

  it('ends on the farm\'s today (India), not the UTC day', async () => {
    vi.setSystemTime(t('2026-12-02T19:00:00Z')); // 00:30 on Dec 3 in India
    expect((await svc.feed(owner, {})).to).toBe('2026-12-03');
  });

  it('gives when and where each photo was taken; a day\'s photos go by when they were taken', async () => {
    repo.workPhotos.mockResolvedValue([
      workPhoto({ id: 7n, createdAt: t('2026-12-01T18:00:00Z') }),
      workPhoto({ id: 8n, takenAt: t('2026-12-01T03:44:00Z'), latitude: '25.180001', longitude: '75.830002', createdAt: t('2026-12-01T19:00:00Z') }),
      workPhoto({ id: 9n, takenAt: t('2026-12-01T12:00:00Z'), createdAt: t('2026-12-01T08:00:00Z') }),
    ]);
    const out = await svc.feed(owner, { kind: 'work' });
    expect(out.items.map((i) => i.id)).toEqual(['work:7', 'work:9', 'work:8']);
    expect(out.items[2]).toMatchObject({ takenAt: t('2026-12-01T03:44:00Z'), savedAt: t('2026-12-01T19:00:00Z'), latitude: 25.180001, longitude: 75.830002 });
    expect(out.items[0]).toMatchObject({ takenAt: null, latitude: null, longitude: null });
  });

  it('a planting with no field has no "where"', async () => {
    repo.recordPhotos.mockResolvedValue([{ ...plantingPhoto, planting: { ...plantingPhoto.planting, zone: null } }] as never);
    expect((await svc.feed(owner, { kind: 'planting' })).items[0].where).toBeNull();
  });

  it('a work photo with no field and no caption has no "where"', async () => {
    repo.workPhotos.mockResolvedValue([workPhoto({ activity: { ...workPhoto().activity, lines: [{ zone: null, activityType: { name: 'Weeding' } }] } })]);
    expect((await svc.feed(owner, { kind: 'work' })).items[0].where).toBeNull();
  });

  it('workers only get their own photos', async () => {
    await svc.feed(worker, {});
    expect((repo.workPhotos.mock.calls[0][0] as { workerId: string }).workerId).toBe('w1');
  });

  it('filters by kind and by field (harvests have no field)', async () => {
    await svc.feed(owner, { kind: 'tree', zoneId: '7', from: '2026-11-01', to: '2026-11-30' });
    expect(repo.workPhotos).not.toHaveBeenCalled();
    expect(repo.harvestPhotos).not.toHaveBeenCalled();
    expect(repo.recordPhotos).toHaveBeenCalledWith(expect.objectContaining({ zoneId: 7n, from: t('2026-11-01'), to: t('2026-11-30') }), FEED_LIMIT + 1, { planting: false, tree: true });
    repo.recordPhotos.mockClear();
    await svc.feed(owner, { zoneId: '7' });
    expect(repo.harvestPhotos).not.toHaveBeenCalled();
    expect(repo.recordPhotos).toHaveBeenCalled();
    repo.recordPhotos.mockClear();
    await svc.feed(owner, { kind: 'harvest' });
    expect(repo.recordPhotos).not.toHaveBeenCalled();
  });

  it('says when there are more photos than one answer holds', async () => {
    repo.workPhotos.mockResolvedValue(Array.from({ length: FEED_LIMIT + 1 }, (_, i) => workPhoto({ id: BigInt(i + 100) })));
    const out = await svc.feed(owner, { kind: 'work' });
    expect(out.items).toHaveLength(FEED_LIMIT);
    expect(out.more).toBe(true);
  });

  it('answers at most `limit` photos when asked for fewer (Today)', async () => {
    repo.workPhotos.mockResolvedValue(Array.from({ length: 4 }, (_, i) => workPhoto({ id: BigInt(i + 100) })));
    const out = await svc.feed(owner, { kind: 'work' }, 3);
    expect(repo.workPhotos).toHaveBeenCalledWith(expect.anything(), 4);
    expect(out.items).toHaveLength(3);
    expect(out.more).toBe(true);
  });

  it('refuses a range that ends before it starts', async () => {
    await expect(svc.feed(owner, { from: '2026-12-02', to: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PhotoFeedRepository', () => {
  const f = { farmId: 'f1', from: t('2026-11-01'), to: t('2026-11-30') };

  it('work and harvest photos: this farm, the range, newest day first, no Drive page links or voice notes; workers and fields narrow it', async () => {
    const prisma = mockPrisma();
    const repo = new PhotoFeedRepository(prisma as never);
    await repo.workPhotos(f, 5);
    expect(prisma.activityPhoto.findMany.mock.calls[0][0]).toMatchObject({
      where: { source: { not: 'GOOGLE_DRIVE' }, ...NOT_VOICE, activity: { farmId: 'f1', activityDate: { gte: f.from, lte: f.to } } },
      orderBy: [{ activity: { activityDate: 'desc' } }, { id: 'desc' }],
      take: 5,
    });
    await repo.workPhotos({ ...f, workerId: 'w1', zoneId: 7n }, 5);
    expect(prisma.activityPhoto.findMany.mock.calls[1][0].where.activity).toMatchObject({ workerId: 'w1', lines: { some: { zoneId: 7n } } });
    await repo.harvestPhotos(f, 5);
    await repo.harvestPhotos({ ...f, workerId: 'w1' }, 5);
    expect(prisma.harvestPhoto.findMany.mock.calls[0][0].where).toEqual({ source: { not: 'GOOGLE_DRIVE' }, ...NOT_VOICE, harvest: { farmId: 'f1', harvestDate: { gte: f.from, lte: f.to } } });
    expect(prisma.harvestPhoto.findMany.mock.calls[1][0].where.harvest.workerId).toBe('w1');
  });

  it('planting and tree photos: only the kinds asked for, narrowed by worker and field', async () => {
    const prisma = mockPrisma();
    const repo = new PhotoFeedRepository(prisma as never);
    await repo.recordPhotos(f, 5, { planting: true, tree: true });
    expect(prisma.photo.findMany.mock.calls[0][0].where).toEqual({
      farmId: 'f1',
      source: { not: 'GOOGLE_DRIVE' },
      ...NOT_VOICE,
      OR: [{ planting: { sowDate: { gte: f.from, lte: f.to } } }, { treeCheck: { checkDate: { gte: f.from, lte: f.to } } }],
    });
    await repo.recordPhotos({ ...f, workerId: 'w1', zoneId: 7n }, 5, { planting: false, tree: true });
    expect(prisma.photo.findMany.mock.calls[1][0].where.OR).toEqual([{ treeCheck: { checkDate: { gte: f.from, lte: f.to }, workerId: 'w1', tree: { zoneId: 7n } } }]);
    await repo.recordPhotos({ ...f, zoneId: 7n }, 5, { planting: true, tree: false });
    expect(prisma.photo.findMany.mock.calls[2][0].where.OR).toEqual([{ planting: { sowDate: { gte: f.from, lte: f.to }, zoneId: 7n } }]);
  });
});

it('search results are read by id, from this farm only', async () => {
  const prisma = mockPrisma();
  await new PhotoFeedRepository(prisma as never).byIds('f1', { work: [1n], harvest: [2n], record: [3n] });
  expect(prisma.activityPhoto.findMany.mock.calls[0][0].where).toEqual({ id: { in: [1n] }, activity: { farmId: 'f1' } });
  expect(prisma.harvestPhoto.findMany.mock.calls[0][0].where).toEqual({ id: { in: [2n] }, harvest: { farmId: 'f1' } });
  expect(prisma.photo.findMany.mock.calls[0][0].where).toEqual({ id: { in: [3n] }, farmId: 'f1' });
});

describe('PhotoFeedController + query', () => {
  it('passes the farm and query to the services', async () => {
    const svc = { feed: vi.fn(async () => ({ items: [] })), search: vi.fn() };
    const lab = { albums: vi.fn(), update: vi.fn() };
    const c = new PhotoFeedController(svc as never, lab as never);
    await c.list(owner, { kind: 'work' });
    expect(svc.feed).toHaveBeenCalledWith(owner, { kind: 'work' });
    c.search(owner, { q: 'okra' });
    expect(svc.search).toHaveBeenCalledWith(owner, { q: 'okra' });
    c.albums(owner);
    expect(lab.albums).toHaveBeenCalledWith(owner);
    c.label(owner, 'work:1', { starred: true });
    expect(lab.update).toHaveBeenCalledWith(owner, 'work:1', { starred: true });
  });

  it('validates the query', async () => {
    expect((await check(PhotoFeedQueryDto, { from: '2026-11-01', kind: 'tree', zoneId: '7' })).errors).toEqual([]);
    expect((await check(PhotoFeedQueryDto, { kind: 'selfie', zoneId: 'x', to: 'soon' })).properties.sort()).toEqual(['kind', 'to', 'zoneId']);
  });
});
