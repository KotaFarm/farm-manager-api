import { Injectable } from '@nestjs/common';
import { PhotoSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NOT_VIDEO } from '../../common/utils/videos';
import { afterCursor, type PageCursor } from '../../common/utils/query.dto';
import { sqlDay } from '../../common/utils/report-sql';
import type { PublicSummaryGroup } from './dto/public.dto';

export interface PublicRange {
  farmId: string;
  from?: Date;
  to?: Date;
}

/**
 * What the public may see of a harvest: date, crop, kg, grade and photos.
 * Never notes (they can hold private remarks) or who entered it.
 */
export const PUBLIC_HARVEST_SELECT = {
  id: true,
  harvestDate: true,
  weightKg: true,
  quality: true,
  crop: { select: { id: true, name: true, category: true } },
  // Pictures only: the website shows them as images (videos stay in the app).
  photos: { where: NOT_VIDEO, select: { url: true, caption: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.HarvestSelect;

/**
 * What the public may see of a tree: tag, species, field, health, tagged day
 * and each check's day and photos. Never notes (tree and check notes can hold
 * private remarks) or who checked it.
 */
export const PUBLIC_TREE_SELECT = {
  id: true,
  tag: true,
  taggedDate: true,
  health: true,
  crop: { select: { id: true, name: true, category: true } },
  zone: { select: { name: true } },
  checks: {
    orderBy: [{ checkDate: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      checkDate: true,
      // AppSheet photos the import couldn't copy keep a Drive page link, not an image.
      photos: {
        where: { source: { not: PhotoSource.GOOGLE_DRIVE }, ...NOT_VIDEO },
        orderBy: { sortOrder: 'asc' },
        select: { url: true, caption: true, takenAt: true },
      },
    },
  },
} satisfies Prisma.TreeSelect;

export type PublicTreeRow = Prisma.TreeGetPayload<{ select: typeof PUBLIC_TREE_SELECT }>;

/** One crop's stock window, added up by the database. */
export interface StockWindowRow {
  id: string;
  harvestedKg: number;
  soldKg: number;
  lastHarvest: Date | null;
  photoUrl: string | null;
}

export type PublicHarvestRow = Prisma.HarvestGetPayload<{ select: typeof PUBLIC_HARVEST_SELECT }>;

function where(r: PublicRange): Prisma.HarvestWhereInput {
  return {
    farmId: r.farmId,
    harvestDate: r.from || r.to ? { gte: r.from, lte: r.to } : undefined,
  };
}

/** Data access for the public read-only API. No rules here. */
@Injectable()
export class PublicRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** An active farm by its slug. */
  findFarm(slug: string) {
    return this.prisma.farm.findFirst({
      where: { slug, isActive: true },
      select: { id: true, slug: true, name: true, timezone: true },
    });
  }

  /** The farm's first logged harvest date, if any. */
  firstHarvest(farmId: string) {
    return this.prisma.harvest.findFirst({
      where: { farmId },
      orderBy: { harvestDate: 'asc' },
      select: { harvestDate: true },
    });
  }

  /**
   * Newest first; `take` rows after `after`: a (date, id) keyset, stable
   * when harvests are added or deleted meanwhile. A bare harvest id is the
   * old cursor (Prisma's row cursor), still accepted.
   */
  listHarvests(range: PublicRange, take: number, after?: PageCursor | bigint) {
    const legacy = typeof after === 'bigint';
    return this.prisma.harvest.findMany({
      where: { ...where(range), ...(legacy ? {} : afterCursor('harvestDate', after)) },
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
      take,
      ...(legacy ? { cursor: { id: after }, skip: 1 } : {}),
      select: PUBLIC_HARVEST_SELECT,
    });
  }

  /** Kilograms and harvest counts per crop or month, added up by the database. */
  harvestGroups(range: PublicRange, groupBy: PublicSummaryGroup) {
    const by = groupBy === 'crop'
      ? { key: Prisma.sql`c.id::text`, label: Prisma.sql`c.name` }
      : { key: Prisma.sql`to_char(h.harvest_date, 'YYYY-MM')`, label: Prisma.sql`to_char(h.harvest_date, 'YYYY-MM')` };
    const conds = [Prisma.sql`h.farm_id = ${range.farmId}::uuid`];
    if (range.from) conds.push(Prisma.sql`h.harvest_date >= ${sqlDay(range.from)}::date`);
    if (range.to) conds.push(Prisma.sql`h.harvest_date <= ${sqlDay(range.to)}::date`);
    return this.prisma.$queryRaw<{ key: string; label: string; weightKg: number; count: number }[]>`
      SELECT ${by.key} AS key, ${by.label} AS label,
             SUM(h.weight_kg)::float8 AS "weightKg", COUNT(*)::int AS count
      FROM harvests h
      JOIN crops c ON c.id = h.crop_id
      WHERE ${Prisma.join(conds, ' AND ')}
      GROUP BY 1, 2`;
  }

  /** Crops with kilograms harvested before entries were logged one by one. */
  cropBaselines(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, baselineKg: { gt: 0 } },
      select: { id: true, name: true, baselineKg: true },
    });
  }

  /** A partner key by its hash, with the farm it is for. */
  findPartnerKey(keyHash: string) {
    return this.prisma.partnerKey.findUnique({
      where: { keyHash },
      select: { id: true, revokedAt: true, lastUsedAt: true, farm: { select: { slug: true } } },
    });
  }

  touchPartnerKey(id: bigint, at: Date) {
    return this.prisma.partnerKey.update({ where: { id }, data: { lastUsedAt: at } });
  }

  /** The farm's crops in use, by name. */
  listCrops(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, localName: true, category: true, description: true },
    });
  }

  /** Active crops that can be sold (not forest trees), with what availability needs. */
  saleableCrops(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true, category: { not: 'TREE' } },
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, localName: true, category: true,
        description: true, shelfLifeDays: true, stockOverride: true,
      },
    });
  }

  /**
   * Per crop, over its own window of `days` (today included, `today` is the
   * farm's day YYYY-MM-DD): kilograms harvested, kilograms sold within
   * `days + graceDays`, the last harvest day ever and the newest showable
   * harvest photo inside the window. One query; each value is a correlated
   * subquery on the crop's indexed rows.
   */
  stockWindows(windows: { id: bigint; days: number }[], today: string, graceDays: number) {
    if (!windows.length) return Promise.resolve([] as StockWindowRow[]);
    const ids = windows.map((w) => w.id.toString());
    const days = windows.map((w) => w.days);
    return this.prisma.$queryRaw<StockWindowRow[]>`
      WITH w AS (SELECT * FROM unnest(${ids}::bigint[], ${days}::int[]) AS t(id, days))
      SELECT w.id::text AS id,
             (SELECT COALESCE(SUM(h.weight_kg), 0)::float8 FROM harvests h
               WHERE h.crop_id = w.id AND h.harvest_date > ${today}::date - w.days) AS "harvestedKg",
             (SELECT COALESCE(SUM(s.quantity_kg), 0)::float8 FROM sales s
               WHERE s.crop_id = w.id AND s.sale_date > ${today}::date - (w.days + ${graceDays}::int)) AS "soldKg",
             (SELECT MAX(h.harvest_date) FROM harvests h WHERE h.crop_id = w.id) AS "lastHarvest",
             (SELECT p.url FROM harvest_photos p JOIN harvests h ON h.id = p.harvest_id
               WHERE h.crop_id = w.id AND h.harvest_date > ${today}::date - w.days
                 AND p.source <> 'GOOGLE_DRIVE' AND p.url NOT LIKE '%/videos/%'
               ORDER BY h.harvest_date DESC, h.id DESC, p.sort_order ASC LIMIT 1) AS "photoUrl"
      FROM w`;
  }

  /** Every tree with its checks (newest first) and their photos. Display fields only. */
  listTrees(farmId: string) {
    return this.prisma.tree.findMany({
      where: { farmId },
      orderBy: { tag: 'asc' },
      select: PUBLIC_TREE_SELECT,
    });
  }
}
