import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { VOICE_EXTENSIONS } from '../../common/utils/videos';
import { PrismaService } from '../../prisma/prisma.service';
import type { PhotoCursor, SearchTerm } from './photo-search.logic';

/** Which table a photo is in: activity_photos, harvest_photos or the shared photos table. */
export type PhotoTable = 'work' | 'harvest' | 'record';

export interface PhotoKey {
  kind: PhotoTable;
  photoId: bigint;
}

/** A photo's labels as they count now (the entry's own, Claude's or a person's). */
export interface LabelRow extends PhotoKey {
  day: string;
  cropId: string | null;
  cropBy: 'entry' | 'ai' | 'person' | null;
  zoneIds: string[];
  starred: boolean;
}

export interface SearchFilter {
  terms: SearchTerm[];
  cropId?: string;
  zoneId?: string;
  month?: string;
  starred?: boolean;
}

export interface AlbumRow {
  id: string;
  count: number;
  cover: string | null;
}

export interface LookRow {
  photoId: bigint;
  url: string;
  day: string;
  work: string | null;
  place: string | null;
  note: string | null;
}

/** Same rule as the feed's `SHOWABLE`: no Drive page links, no voice notes. */
const showable = (p: Prisma.Sql) => Prisma.sql`${p}.source::text <> 'GOOGLE_DRIVE' AND ${p}.url !~* ${`\\.(${VOICE_EXTENSIONS.join('|')})$`}`;

/**
 * Every photo of the farm with its labels, the one place the label rules
 * live in SQL:
 *  - crop: a person's fix, else the entry's own crop (harvest, planting,
 *    tree), else what Claude saw, else the main crop of the work's field;
 *  - places: a person's pick, else the entry's own fields (a photo update's
 *    field travels as the photo's caption);
 *  - txt: words to search besides the labels.
 */
function labelled(farmId: string): Prisma.Sql {
  const join = (kind: PhotoTable, p: Prisma.Sql) =>
    Prisma.sql`LEFT JOIN photo_labels l ON l.farm_id = ${farmId}::uuid AND l.kind = ${kind} AND l.photo_id = ${p}.id`;
  const crop = (own: Prisma.Sql) => Prisma.sql`CASE WHEN l.crop_by = 'person' THEN l.crop_id ELSE COALESCE(${own}, l.crop_id) END`;
  const cropBy = (own: Prisma.Sql) => Prisma.sql`CASE WHEN l.crop_by = 'person' THEN 'person' WHEN ${own} IS NOT NULL THEN 'entry' ELSE l.crop_by END`;
  const ap = Prisma.sql`ap`;
  const hp = Prisma.sql`hp`;
  const rp = Prisma.sql`rp`;
  const harvestCrop = Prisma.sql`h.crop_id`;
  const recordCrop = Prisma.sql`COALESCE(pt.crop_id, t.crop_id)`;
  return Prisma.sql`
    SELECT 'work' AS kind, ap.id AS photo_id, ap.url, a.activity_date AS day,
           CASE WHEN l.crop_by = 'person' THEN l.crop_id ELSE COALESCE(l.crop_id, w.crop_id) END AS crop_id,
           CASE WHEN l.crop_by = 'person' OR l.crop_id IS NOT NULL THEN l.crop_by WHEN w.crop_id IS NOT NULL THEN 'entry' END AS crop_by,
           CASE WHEN l.zone_id IS NOT NULL THEN ARRAY[l.zone_id::text] WHEN w.zones IS NOT NULL THEN w.zones
                ELSE ARRAY(SELECT z.id::text FROM zones z WHERE z.farm_id = a.farm_id AND lower(z.name) = lower(trim(ap.caption))) END AS zone_ids,
           COALESCE(l.starred, false) AS starred, l.looked_at,
           concat_ws(' ', 'work', w.types, ap.caption, a.description, wk.name, pf.full_name, a.other_worker) AS txt
    FROM activity_photos ap
    JOIN activities a ON a.id = ap.activity_id
    LEFT JOIN workers wk ON wk.id = a.worker_id
    LEFT JOIN profiles pf ON pf.id = a.created_by
    LEFT JOIN LATERAL (
      SELECT array_agg(DISTINCT al.zone_id::text) FILTER (WHERE al.zone_id IS NOT NULL) AS zones,
             (array_agg(z.crop_id ORDER BY al.sort_order) FILTER (WHERE z.crop_id IS NOT NULL))[1] AS crop_id,
             string_agg(DISTINCT concat_ws(' ', ty.name, ty.local_name), ' ') AS types
      FROM activity_lines al
      JOIN activity_types ty ON ty.id = al.activity_type_id
      LEFT JOIN zones z ON z.id = al.zone_id
      WHERE al.activity_id = a.id
    ) w ON true
    ${join('work', ap)}
    WHERE a.farm_id = ${farmId}::uuid AND ${showable(ap)}
    UNION ALL
    SELECT 'harvest', hp.id, hp.url, h.harvest_date, ${crop(harvestCrop)}, ${cropBy(harvestCrop)},
           CASE WHEN l.zone_id IS NOT NULL THEN ARRAY[l.zone_id::text] ELSE ARRAY[]::text[] END,
           COALESCE(l.starred, false), l.looked_at,
           concat_ws(' ', 'harvest', hp.caption, h.notes, wk.name, pf.full_name)
    FROM harvest_photos hp
    JOIN harvests h ON h.id = hp.harvest_id
    LEFT JOIN workers wk ON wk.id = h.worker_id
    LEFT JOIN profiles pf ON pf.id = h.created_by
    ${join('harvest', hp)}
    WHERE h.farm_id = ${farmId}::uuid AND ${showable(hp)}
    UNION ALL
    SELECT 'record', rp.id, rp.url, COALESCE(pt.sow_date, tc.check_date), ${crop(recordCrop)}, ${cropBy(recordCrop)},
           array_remove(ARRAY[COALESCE(l.zone_id, pt.zone_id, t.zone_id)::text], NULL),
           COALESCE(l.starred, false), l.looked_at,
           concat_ws(' ', CASE WHEN pt.id IS NULL THEN 'tree check' ELSE 'planting' END, t.tag, rp.caption, pt.notes, tc.notes, wk.name, pf.full_name)
    FROM photos rp
    LEFT JOIN plantings pt ON pt.id = rp.planting_id
    LEFT JOIN tree_checks tc ON tc.id = rp.tree_check_id
    LEFT JOIN trees t ON t.id = tc.tree_id
    LEFT JOIN workers wk ON wk.id = COALESCE(pt.worker_id, tc.worker_id)
    LEFT JOIN profiles pf ON pf.id = COALESCE(pt.created_by, tc.created_by)
    ${join('record', rp)}
    WHERE rp.farm_id = ${farmId}::uuid AND (pt.id IS NOT NULL OR tc.id IS NOT NULL) AND ${showable(rp)}`;
}

/** One word: a crop, a place, a month, a year or the start of a word in the entry. */
function termSql(t: SearchTerm): Prisma.Sql {
  return Prisma.sql`(p.crop_id::text = ANY(${t.cropIds}::text[]) OR p.zone_ids && ${t.zoneIds}::text[]
    OR EXTRACT(MONTH FROM p.day)::int = ANY(${t.months}::int[]) OR EXTRACT(YEAR FROM p.day)::int = ${t.year}::int
    OR (' ' || regexp_replace(p.txt, '[[:punct:]]+', ' ', 'g')) ILIKE ${`% ${t.word}%`})`;
}

function searchWhere(f: SearchFilter): Prisma.Sql {
  const and = f.terms.map(termSql);
  if (f.cropId) and.push(Prisma.sql`p.crop_id::text = ${f.cropId}`);
  if (f.zoneId) and.push(Prisma.sql`${f.zoneId} = ANY(p.zone_ids)`);
  if (f.month) and.push(Prisma.sql`to_char(p.day, 'YYYY-MM') = ${f.month}`);
  if (f.starred) and.push(Prisma.sql`p.starred`);
  return and.length ? Prisma.join(and, ' AND ') : Prisma.sql`true`;
}

const LABEL_COLUMNS = Prisma.sql`p.kind, p.photo_id AS "photoId", to_char(p.day, 'YYYY-MM-DD') AS day, p.crop_id::text AS "cropId",
  p.crop_by AS "cropBy", p.zone_ids AS "zoneIds", p.starred`;
/** An album's picture: a starred photo first, else the newest; never a video. */
const COVER = Prisma.sql`(array_agg(p.url ORDER BY p.starred DESC, p.day DESC, p.photo_id DESC) FILTER (WHERE p.url NOT LIKE '%/videos/%'))[1]`;

/** Photo labels: reading them with the rules above, and keeping people's and Claude's. */
@Injectable()
export class PhotoLabelsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The farm's crop and place names (hidden ones too: old photos keep them). */
  names(farmId: string) {
    return Promise.all([
      this.prisma.crop.findMany({
        where: { farmId },
        select: { id: true, name: true, localName: true, active: true, aliases: { select: { alias: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.zone.findMany({ where: { farmId }, select: { id: true, name: true, localName: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
  }

  /** The labels of these photos (only the farm's own come back). */
  labelsOf(farmId: string, keys: PhotoKey[]): Promise<LabelRow[]> {
    const names = keys.map((k) => `${k.kind}:${k.photoId}`);
    return this.prisma.$queryRaw<LabelRow[]>`
      SELECT ${LABEL_COLUMNS} FROM (${labelled(farmId)}) p WHERE p.kind || ':' || p.photo_id = ANY(${names}::text[])`;
  }

  /** One page of matches, newest day first. */
  search(farmId: string, f: SearchFilter, after: PhotoCursor | null, take: number): Promise<LabelRow[]> {
    const page = after ? Prisma.sql`AND (p.day, p.kind, p.photo_id) < (${after.day}::date, ${after.kind}, ${after.photoId})` : Prisma.empty;
    return this.prisma.$queryRaw<LabelRow[]>`
      SELECT ${LABEL_COLUMNS} FROM (${labelled(farmId)}) p
      WHERE ${searchWhere(f)} ${page}
      ORDER BY p.day DESC, p.kind DESC, p.photo_id DESC LIMIT ${take}`;
  }

  async count(farmId: string, f: SearchFilter): Promise<number> {
    const [row] = await this.prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM (${labelled(farmId)}) p WHERE ${searchWhere(f)}`;
    return row.n;
  }

  /** What there is to browse: photos per crop, per place and per month, and the newest starred ones. */
  albums(farmId: string, covers: number) {
    const all = labelled(farmId);
    return Promise.all([
      this.prisma.$queryRaw<AlbumRow[]>`
        SELECT p.crop_id::text AS id, COUNT(*)::int AS count, ${COVER} AS cover
        FROM (${all}) p WHERE p.crop_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.$queryRaw<AlbumRow[]>`
        SELECT z.id AS id, COUNT(*)::int AS count, ${COVER} AS cover
        FROM (${all}) p CROSS JOIN LATERAL unnest(p.zone_ids) AS z(id) GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.$queryRaw<{ month: string; count: number }[]>`
        SELECT to_char(p.day, 'YYYY-MM') AS month, COUNT(*)::int AS count FROM (${all}) p GROUP BY 1 ORDER BY 1 DESC`,
      this.prisma.$queryRaw<{ url: string; total: number }[]>`
        SELECT p.url, (COUNT(*) OVER ())::int AS total
        FROM (${all}) p WHERE p.starred ORDER BY (p.url LIKE '%/videos/%'), p.day DESC, p.photo_id DESC LIMIT ${covers}`,
    ]);
  }

  /** A person's fix or star. */
  save(farmId: string, key: PhotoKey, data: { cropId?: bigint | null; cropBy?: 'person'; zoneId?: bigint | null; starred?: boolean; updatedBy: string }) {
    return this.prisma.photoLabel.upsert({
      where: { farmId_kind_photoId: { farmId, ...key } },
      create: { farmId, ...key, ...data },
      update: data,
      select: { id: true },
    });
  }

  // ── Claude's part ──

  farmsBySlug(slugs: string[]) {
    return this.prisma.farm.findMany({ where: { slug: { in: slugs }, isActive: true }, select: { id: true, slug: true } });
  }

  /** Work photos (never videos) with no crop that Claude hasn't looked at, newest first, with the entry's facts. */
  unlooked(farmId: string, take: number): Promise<LookRow[]> {
    return this.prisma.$queryRaw<LookRow[]>`
      SELECT p.photo_id AS "photoId", p.url, to_char(p.day, 'YYYY-MM-DD') AS day, a.description AS note,
             (SELECT string_agg(DISTINCT ty.name, ', ') FROM activity_lines al JOIN activity_types ty ON ty.id = al.activity_type_id WHERE al.activity_id = a.id) AS work,
             COALESCE((SELECT string_agg(z.name, ', ') FROM zones z WHERE z.id::text = ANY(p.zone_ids)), ap.caption) AS place
      FROM (${labelled(farmId)}) p
      JOIN activity_photos ap ON ap.id = p.photo_id
      JOIN activities a ON a.id = ap.activity_id
      WHERE p.kind = 'work' AND p.crop_id IS NULL AND p.crop_by IS NULL AND p.looked_at IS NULL
        AND ap.source::text = 'SUPABASE' AND p.url NOT LIKE '%/videos/%'
      ORDER BY p.day DESC, p.photo_id DESC LIMIT ${take}`;
  }

  /**
   * What Claude saw. One statement, so a crop a person picks meanwhile is
   * never replaced: only the look and its cost are noted then.
   */
  saveLooks(farmId: string, looks: { photoId: bigint; cropId: bigint | null; costUsd: number }[], at: Date) {
    const rows = looks.map(
      (l) => Prisma.sql`(${farmId}::uuid, 'work', ${l.photoId}, ${l.cropId}::bigint, ${l.cropId === null ? null : 'ai'}::text, ${at}::timestamp, ${l.costUsd}::numeric, ${at}::timestamp)`,
    );
    return this.prisma.$executeRaw`
      INSERT INTO photo_labels (farm_id, kind, photo_id, crop_id, crop_by, looked_at, cost_usd, updated_at)
      VALUES ${Prisma.join(rows)}
      ON CONFLICT (farm_id, kind, photo_id) DO UPDATE SET
        crop_id = CASE WHEN photo_labels.crop_by = 'person' THEN photo_labels.crop_id ELSE EXCLUDED.crop_id END,
        crop_by = CASE WHEN photo_labels.crop_by = 'person' THEN 'person' ELSE EXCLUDED.crop_by END,
        looked_at = EXCLUDED.looked_at, cost_usd = photo_labels.cost_usd + EXCLUDED.cost_usd, updated_at = EXCLUDED.updated_at`;
  }

  /** Dollars spent on labels since `from`, all farms. */
  async spentSince(from: Date): Promise<number> {
    const r = await this.prisma.photoLabel.aggregate({ where: { lookedAt: { gte: from } }, _sum: { costUsd: true } });
    return Number(r._sum.costUsd ?? 0);
  }
}
