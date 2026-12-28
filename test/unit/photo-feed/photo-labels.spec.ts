import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import { PhotoLabelDto, PhotoSearchDto } from '../../../src/modules/photo-feed/dto/photo-feed.dto';
import { PhotoLabelsRepository, type LabelRow } from '../../../src/modules/photo-feed/photo-labels.repository';
import { PhotoLabelsService, SEARCH_PAGE, keyOf } from '../../../src/modules/photo-feed/photo-labels.service';
import { MAX_WORDS, decodePhotoCursor, encodePhotoCursor, toTerms } from '../../../src/modules/photo-feed/photo-search.logic';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const ctx: FarmContext = { farmId: 'f1', role: 'owner', permissions: ['field:write'], principal: { kind: 'member', userId: 'u1', email: 'o@x.y' } };
const crops = [
  { id: 5n, name: 'Okra', localName: 'भिंडी', active: true, aliases: [{ alias: 'Bhindi' }] },
  { id: 6n, name: 'Bottle Gourd', localName: null, active: true, aliases: [] },
];
const zones = [{ id: 1n, name: 'Shade net', localName: null }, { id: 2n, name: 'Okra Field', localName: 'भिंडी खेत' }];
const row = (over: Partial<LabelRow> = {}): LabelRow => ({ kind: 'work', photoId: 1n, day: '2026-10-22', cropId: '5', cropBy: 'ai', zoneIds: ['1', '77'], starred: false, ...over });

function setup(rows: LabelRow[] = [row()]) {
  const repo = {
    names: vi.fn(async () => [crops, zones]),
    labelsOf: vi.fn(async (..._a: unknown[]) => rows),
    search: vi.fn(async (..._a: unknown[]) => rows),
    count: vi.fn(async (..._a: unknown[]) => 9),
    albums: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => [
      [{ id: '5', count: 3, cover: 'https://s/a.jpg' }, { id: '404', count: 1, cover: null }],
      [{ id: '1', count: 2, cover: null }],
      [{ month: '2026-10', count: 3 }],
      [{ url: 'https://s/s.jpg', total: 4 }],
    ]),
    save: vi.fn(async (..._a: unknown[]) => ({ id: 1n })),
  };
  return { repo, svc: new PhotoLabelsService(repo as unknown as PhotoLabelsRepository) };
}

describe('toTerms: what the words typed could mean', () => {
  const list = crops.map((c) => ({ id: String(c.id), name: c.name, localName: c.localName, aliases: c.aliases.map((a) => a.alias) }));
  const places = zones.map((z) => ({ id: String(z.id), name: z.name, localName: z.localName }));
  const terms = (q: string) => toTerms(q, list, places);

  it('finds crops and places by the start of any of their names, English or Hindi, and plurals', () => {
    expect(terms('OKR')[0]).toEqual({ word: 'okr', cropIds: ['5'], zoneIds: ['2'], months: [], year: null });
    for (const q of ['okras', 'bhindi', 'भिंडी']) expect(terms(q)[0].cropIds).toEqual(['5']);
    expect(terms('gourd')[0].cropIds).toEqual(['6']);
    expect(terms('shade')[0].zoneIds).toEqual(['1']);
    expect(terms('tomatoes')[0].cropIds).toEqual([]);
  });

  it('reads months (three letters at least) and years', () => {
    expect(terms('photos of okra in oct 2026').map((t) => [t.word, t.months, t.year])).toEqual([['okra', [], null], ['oct', [10], null], ['2026', [], 2026]]);
    expect(terms('अक्टूबर')[0].months).toEqual([10]);
    expect(terms('मई')[0].months).toEqual([5]);
    expect(terms('ma')[0].months).toEqual([]);
  });

  it('keeps letters and digits only, and a few words', () => {
    expect(terms("100%_'; drop").map((t) => t.word)).toEqual(['100', 'drop']);
    expect(terms('x '.repeat(20))).toHaveLength(MAX_WORDS);
    expect(terms('  ')).toEqual([]);
  });
});

it('page cursors come back as they went; anything else is refused', () => {
  const c = { day: '2026-10-22', kind: 'work', photoId: 12n };
  expect(decodePhotoCursor(encodePhotoCursor(c))).toEqual(c);
  expect(decodePhotoCursor('nonsense')).toBeNull();
});

it('photo ids: plantings and tree checks share a table; anything else is refused', () => {
  expect(keyOf('work:1')).toEqual({ kind: 'work', photoId: 1n });
  expect(keyOf('harvest:2')).toEqual({ kind: 'harvest', photoId: 2n });
  expect(keyOf('planting:3')).toEqual({ kind: 'record', photoId: 3n });
  expect(keyOf('tree:4')).toEqual({ kind: 'record', photoId: 4n });
  expect(() => keyOf('sale:4')).toThrow(BadRequestException);
});

describe('PhotoLabelsService', () => {
  it('adds labels to photos; a photo with none, or a place since deleted, has no label', async () => {
    const { svc, repo } = setup();
    const out = await svc.decorate('f1', [{ id: 'work:1' }, { id: 'tree:9' }]);
    expect(repo.labelsOf).toHaveBeenCalledWith('f1', [{ kind: 'work', photoId: 1n }, { kind: 'record', photoId: 9n }]);
    expect(out[0]).toEqual({ id: 'work:1', crop: { id: '5', name: 'Okra', localName: 'भिंडी' }, cropBy: 'ai', places: [{ id: '1', name: 'Shade net', localName: null }], starred: false });
    expect(out[1]).toEqual({ id: 'tree:9', crop: null, cropBy: null, places: [], starred: false });
    repo.names.mockClear();
    expect(await svc.decorate('f1', [])).toEqual([]);
    expect(repo.names).not.toHaveBeenCalled();
  });

  it('searches a page at a time; the total comes once', async () => {
    const rows = Array.from({ length: SEARCH_PAGE + 1 }, (_, i) => row({ photoId: BigInt(500 - i) }));
    const { svc, repo } = setup(rows);
    const first = await svc.find('f1', { q: 'okra', cropId: '5', zoneId: '1', month: '2026-10', starred: true });
    expect(first.rows).toHaveLength(SEARCH_PAGE);
    expect(first.total).toBe(9);
    expect(repo.search.mock.calls[0]).toEqual(['f1', { terms: [expect.objectContaining({ word: 'okra', cropIds: ['5'] })], cropId: '5', zoneId: '1', month: '2026-10', starred: true }, null, SEARCH_PAGE + 1]);
    repo.search.mockResolvedValueOnce([row()]);
    const next = await svc.find('f1', { cursor: first.nextCursor as string });
    expect(repo.search.mock.calls[1][2]).toEqual({ day: '2026-10-22', kind: 'work', photoId: 441n });
    expect(next).toMatchObject({ total: null, nextCursor: null });
    expect(repo.count).toHaveBeenCalledTimes(1);
    await expect(svc.find('f1', { cursor: 'nonsense' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('albums: crops and places with photos, months, and "To show"', async () => {
    const { svc, repo } = setup();
    expect(await svc.albums(ctx)).toEqual({
      crops: [{ id: '5', name: 'Okra', localName: 'भिंडी', count: 3, cover: 'https://s/a.jpg' }],
      places: [{ id: '1', name: 'Shade net', localName: null, count: 2, cover: null }],
      months: [{ month: '2026-10', count: 3 }],
      starred: { count: 4, covers: ['https://s/s.jpg'] },
    });
    repo.albums.mockResolvedValueOnce([[], [], [], []]);
    expect((await svc.albums(ctx)).starred).toEqual({ count: 0, covers: [] });
  });

  it('a person fixes the crop or place, clears them, or stars; only what is sent changes', async () => {
    const { svc, repo } = setup();
    expect(await svc.update(ctx, 'work:1', { cropId: '6', zoneId: '2' })).toMatchObject({ id: 'work:1', crop: { name: 'Okra' } });
    const key = { kind: 'work', photoId: 1n };
    expect(repo.save).toHaveBeenLastCalledWith('f1', key, { cropId: 6n, cropBy: 'person', zoneId: 2n, updatedBy: 'u1' });
    await svc.update(ctx, 'work:1', { cropId: null, zoneId: null });
    expect(repo.save).toHaveBeenLastCalledWith('f1', key, { cropId: null, cropBy: 'person', zoneId: null, updatedBy: 'u1' });
    await svc.update(ctx, 'work:1', { starred: true });
    expect(repo.save).toHaveBeenLastCalledWith('f1', key, { starred: true, updatedBy: 'u1' });
  });

  it('refuses another farm’s photo, crop or place', async () => {
    const { svc, repo } = setup([]);
    await expect(svc.update(ctx, 'work:1', { starred: true })).rejects.toBeInstanceOf(NotFoundException);
    repo.labelsOf.mockResolvedValue([row()]);
    await expect(svc.update(ctx, 'work:1', { cropId: '99' })).rejects.toThrow('crop');
    await expect(svc.update(ctx, 'work:1', { zoneId: '99' })).rejects.toThrow('place');
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe('PhotoLabelsRepository', () => {
  /** A raw query's text and values, nested fragments joined. */
  const sent = (call: unknown[]) => {
    const values: unknown[] = [];
    const join = (strings: readonly string[], vals: unknown[]): string =>
      strings.reduce((text, s, i) => {
        if (i === 0) return s;
        const v = vals[i - 1] as { strings?: string[]; values?: unknown[] } | null;
        if (v && typeof v === 'object' && Array.isArray(v.strings)) return text + join(v.strings, v.values as unknown[]) + s;
        values.push(v);
        return `${text}?${s}`;
      }, '');
    return { text: join(call[0] as readonly string[], call.slice(1)), values };
  };
  const setupRepo = () => {
    const prisma = mockPrisma() as ReturnType<typeof mockPrisma> & { $queryRaw: ReturnType<typeof vi.fn>; $executeRaw: ReturnType<typeof vi.fn> };
    prisma.$queryRaw.mockResolvedValue([{ n: 3 }]);
    return { prisma, repo: new PhotoLabelsRepository(prisma as never) };
  };

  it('names: hidden crops too, this farm only', async () => {
    const { prisma, repo } = setupRepo();
    await repo.names('f1');
    expect(prisma.crop.findMany.mock.calls[0][0].where).toEqual({ farmId: 'f1' });
    expect(prisma.zone.findMany.mock.calls[0][0].where).toEqual({ farmId: 'f1' });
  });

  it('reads labels of named photos on this farm', async () => {
    const { prisma, repo } = setupRepo();
    await repo.labelsOf('f1', [{ kind: 'work', photoId: 1n }]);
    const q = sent(prisma.$queryRaw.mock.calls[0]);
    expect(q.values).toContain('f1');
    expect(q.values).toContainEqual(['work:1']);
    expect(q.text).toContain("source::text <> 'GOOGLE_DRIVE'");
  });

  it('search: every filter narrows, words travel as values, pages follow the cursor', async () => {
    const { prisma, repo } = setupRepo();
    const terms = [{ word: 'okra', cropIds: ['5'], zoneIds: [], months: [10], year: null }];
    await repo.search('f1', { terms, cropId: '5', zoneId: '1', month: '2026-10', starred: true }, { day: '2026-10-22', kind: 'work', photoId: 9n }, 61);
    const q = sent(prisma.$queryRaw.mock.calls[0]);
    expect(q.values).toEqual(expect.arrayContaining(['% okra%', '2026-10', '2026-10-22', 9n, 61]));
    expect(q.text).not.toContain('okra');
    expect(q.text).toContain('AND p.starred');
    await repo.search('f1', { terms: [] }, null, 61);
    expect(sent(prisma.$queryRaw.mock.calls[1]).text).toMatch(/WHERE true\s+ORDER BY/);
    expect(await repo.count('f1', { terms: [] })).toBe(3);
  });

  it('albums and photos waiting for a look are one query each', async () => {
    const { prisma, repo } = setupRepo();
    await repo.albums('f1', 3);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(4);
    await repo.unlooked('f1', 10);
    expect(sent(prisma.$queryRaw.mock.calls[4]).text).toContain('p.looked_at IS NULL');
  });

  it('saves a person’s fix, and Claude’s looks without replacing it', async () => {
    const { prisma, repo } = setupRepo();
    await repo.save('f1', { kind: 'work', photoId: 1n }, { starred: true, updatedBy: 'u1' });
    expect(prisma.photoLabel.upsert).toHaveBeenCalledWith({
      where: { farmId_kind_photoId: { farmId: 'f1', kind: 'work', photoId: 1n } },
      create: { farmId: 'f1', kind: 'work', photoId: 1n, starred: true, updatedBy: 'u1' },
      update: { starred: true, updatedBy: 'u1' },
      select: { id: true },
    });
    await repo.saveLooks('f1', [{ photoId: 1n, cropId: 5n, costUsd: 0.001 }, { photoId: 2n, cropId: null, costUsd: 0.001 }], new Date());
    const q = sent(prisma.$executeRaw.mock.calls[0]);
    expect(q.values.filter((v) => v === 'ai')).toHaveLength(1);
    expect(q.text).toContain("photo_labels.crop_by = 'person'");
  });

  it('spend and farms', async () => {
    const { prisma, repo } = setupRepo();
    prisma.photoLabel.aggregate.mockResolvedValueOnce({ _sum: { costUsd: '1.5' } }).mockResolvedValueOnce({ _sum: { costUsd: null } });
    expect(await repo.spentSince(new Date())).toBe(1.5);
    expect(await repo.spentSince(new Date())).toBe(0);
    await repo.farmsBySlug(['kovana']);
    expect(prisma.farm.findMany.mock.calls[0][0].where).toEqual({ slug: { in: ['kovana'] }, isActive: true });
  });
});

it('checks what phones send', async () => {
  expect((await check(PhotoSearchDto, { q: 'okra', cropId: '5', zoneId: '1', month: '2026-10', starred: 'true', cursor: 'abc' })).errors).toEqual([]);
  expect((await check(PhotoSearchDto, { starred: '1' })).instance.starred).toBe(true);
  expect((await check(PhotoSearchDto, { starred: true })).instance.starred).toBe(true);
  expect((await check(PhotoSearchDto, { q: 'x'.repeat(101), cropId: 'x', zoneId: 'x', month: '2026-13', cursor: '!' })).properties.sort()).toEqual(['cropId', 'cursor', 'month', 'q', 'zoneId']);
  expect((await check(PhotoLabelDto, { cropId: 5, zoneId: null, starred: false })).errors).toEqual([]);
  expect((await check(PhotoLabelDto, { cropId: 'okra', starred: 'yes' })).properties.sort()).toEqual(['cropId', 'starred']);
});
