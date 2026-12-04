import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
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
  photos: { select: { url: true, caption: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.HarvestSelect;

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
      select: { id: true, name: true, localName: true, category: true },
    });
  }
}
