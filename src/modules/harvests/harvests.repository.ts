import { Injectable } from '@nestjs/common';
import { HarvestQuality, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { MonthGroupRow } from './harvest-months.logic';
import { versionedWhere } from '../../common/http/if-match';

/** Everything a harvest is shown with. */
import { PERSON } from '../../common/utils/audit';
import { photoColumns, type PhotoRow } from '../../common/utils/photos';
import { afterCursor, type PageCursor } from '../../common/utils/query.dto';
import { sqlDay } from '../../common/utils/report-sql';
import type { HarvestGroup } from './dto/harvest.dto';
import { noteDeletion } from '../../common/utils/deletions';

export const HARVEST_INCLUDE = {
  crop: { select: { id: true, name: true, localName: true } },
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  editedBy: PERSON,
  photos: { orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.HarvestInclude;

export type HarvestRecord = Prisma.HarvestGetPayload<{ include: typeof HARVEST_INCLUDE }>;

export interface CreateHarvestInput {
  farmId: string;
  cropId: bigint;
  harvestDate: Date;
  weightKg: number;
  quality?: HarvestQuality;
  notes?: string;
  clientId?: string;
  workerId?: string;
  createdBy?: string;
  photos: PhotoRow[];
}

export interface UpdateHarvestInput {
  harvestDate?: Date;
  cropId?: bigint;
  weightKg?: number;
  quality?: HarvestQuality | null;
  notes?: string | null;
  updatedBy?: string;
  /** Photos added with this fix; the harvest's own stay. */
  photos?: PhotoRow[];
}

export interface HarvestFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  workerId?: string;
}

/** SQL key and label per report grouping (fixed fragments, never user text). */
const HARVEST_GROUP_SQL: Record<HarvestGroup, { key: Prisma.Sql; label: Prisma.Sql }> = {
  crop: { key: Prisma.sql`'crop:' || c.id::text`, label: Prisma.sql`c.name` },
  month: { key: Prisma.sql`'month:' || to_char(h.harvest_date, 'YYYY-MM')`, label: Prisma.sql`to_char(h.harvest_date, 'YYYY-MM')` },
  grade: {
    key: Prisma.sql`'grade:' || COALESCE(h.quality::text, 'none')`,
    label: Prisma.sql`CASE h.quality::text WHEN 'HIGH' THEN 'High' WHEN 'MEDIUM' THEN 'Medium' WHEN 'LOW' THEN 'Low' ELSE 'Not graded' END`,
  },
  worker: {
    key: Prisma.sql`'by:' || COALESCE(w.id::text, p.id::text, 'unknown')`,
    label: Prisma.sql`COALESCE(w.name, p.full_name, p.email, 'Unknown')`,
  },
};

function harvestSqlWhere(f: HarvestFilter): Prisma.Sql {
  const parts = [Prisma.sql`h.farm_id = ${f.farmId}::uuid`];
  if (f.cropId !== undefined) parts.push(Prisma.sql`h.crop_id = ${f.cropId}`);
  if (f.workerId !== undefined) parts.push(Prisma.sql`h.worker_id = ${f.workerId}::uuid`);
  if (f.from) parts.push(Prisma.sql`h.harvest_date >= ${sqlDay(f.from)}::date`);
  if (f.to) parts.push(Prisma.sql`h.harvest_date <= ${sqlDay(f.to)}::date`);
  return Prisma.join(parts, ' AND ');
}

/** Data access for harvests. No rules here. */
@Injectable()
export class HarvestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: CreateHarvestInput) {
    return this.prisma.harvest.create({
      data: {
        farmId: input.farmId,
        cropId: input.cropId,
        harvestDate: input.harvestDate,
        weightKg: input.weightKg,
        quality: input.quality,
        notes: input.notes,
        clientId: input.clientId,
        workerId: input.workerId,
        createdBy: input.createdBy,
        photos: {
          create: input.photos.map(photoColumns),
        },
      },
      include: HARVEST_INCLUDE,
    });
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.harvest.findUnique({
      where: { farmId_clientId: { farmId, clientId } },
      include: HARVEST_INCLUDE,
    });
  }

  findById(farmId: string, id: bigint) {
    return this.prisma.harvest.findFirst({
      where: { id, farmId },
      select: { id: true, workerId: true, createdAt: true, photos: { select: { url: true } } },
    });
  }

  /** The crop, if it belongs to this farm. */
  findCrop(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  /** Crops with kilograms harvested before entries were logged one by one. */
  cropBaselines(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, baselineKg: { gt: 0 } },
      select: { id: true, name: true, baselineKg: true },
    });
  }

  /**
   * `expected`: apply only if the row still has this version (else Prisma's
   * P2025). `photos` are added after the `after` photos it already has.
   */
  update(id: bigint, { photos, ...data }: UpdateHarvestInput, expected?: number, after = 0) {
    return this.prisma.harvest.update({
      where: versionedWhere(id, expected),
      data: {
        ...data,
        version: { increment: 1 },
        ...(photos?.length ? { photos: { create: photos.map((p, i) => photoColumns(p, after + i)) } } : {}),
      },
      include: HARVEST_INCLUDE,
    });
  }

  /** Photos go with it (cascade). */
  delete(farmId: string, id: bigint) {
    return this.prisma.$transaction([
      this.prisma.harvest.delete({ where: { id } }),
      ...noteDeletion(this.prisma, farmId, 'harvest', id),
    ]);
  }

  /** Newest first; `after` continues a page (keyset on date, id). */
  list(filter: HarvestFilter, take: number, after?: PageCursor) {
    return this.prisma.harvest.findMany({
      where: { ...this.where(filter), ...afterCursor('harvestDate', after) },
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
      take,
      include: HARVEST_INCLUDE,
    });
  }

  /** Oldest first, `take` rows after harvest id `afterId` (exports page through everything). */
  exportPage(filter: HarvestFilter, take: number, afterId?: bigint) {
    return this.prisma.harvest.findMany({
      where: this.where(filter),
      orderBy: [{ harvestDate: 'asc' }, { id: 'asc' }],
      take,
      ...(afterId === undefined ? {} : { cursor: { id: afterId }, skip: 1 }),
      include: HARVEST_INCLUDE,
    });
  }

  /**
   * Kilograms and counts per group, added up by the database (one small
   * answer however many harvests there are). Keys and labels are the same
   * as the report always used: `crop:<id>`, `month:YYYY-MM`,
   * `grade:HIGH|…|none`, `by:<worker or profile id>`.
   */
  reportGroups(filter: HarvestFilter, groupBy: HarvestGroup) {
    const g = HARVEST_GROUP_SQL[groupBy];
    return this.prisma.$queryRaw<{ key: string; label: string; weightKg: number; count: number }[]>`
      SELECT ${g.key} AS key, ${g.label} AS label,
             SUM(h.weight_kg)::float8 AS "weightKg", COUNT(*)::int AS count
      FROM harvests h
      JOIN crops c ON c.id = h.crop_id
      LEFT JOIN workers w ON w.id = h.worker_id
      LEFT JOIN profiles p ON p.id = h.created_by
      WHERE ${harvestSqlWhere(filter)}
      GROUP BY 1, 2`;
  }

  /**
   * Kilograms and counts per crop, year and calendar month, added up by the
   * database (`toHarvestMonths` turns them into each crop's best months).
   */
  monthGroups(filter: HarvestFilter) {
    return this.prisma.$queryRaw<MonthGroupRow[]>`
      SELECT c.id::text AS "cropId", c.name AS name, c.local_name AS "localName",
             EXTRACT(YEAR FROM h.harvest_date)::int AS year,
             EXTRACT(MONTH FROM h.harvest_date)::int AS month,
             SUM(h.weight_kg)::float8 AS "weightKg", COUNT(*)::int AS count
      FROM harvests h
      JOIN crops c ON c.id = h.crop_id
      WHERE ${harvestSqlWhere(filter)}
      GROUP BY 1, 2, 3, 4, 5`;
  }

  private where(filter: HarvestFilter): Prisma.HarvestWhereInput {
    return {
      farmId: filter.farmId,
      cropId: filter.cropId,
      workerId: filter.workerId,
      harvestDate: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
    };
  }
}
