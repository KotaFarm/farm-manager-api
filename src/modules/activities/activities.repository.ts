import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { versionedWhere } from '../../common/http/if-match';
import { photoColumns, type PhotoRow } from '../../common/utils/photos';
import { afterCursor, type PageCursor } from '../../common/utils/query.dto';
import { sqlDay } from '../../common/utils/report-sql';
import type { ReportGroup } from './dto/activity.dto';
import { noteDeletion } from '../../common/utils/deletions';

/** Everything an activity is shown with. */
export const ACTIVITY_INCLUDE = {
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  photos: { orderBy: { sortOrder: 'asc' } },
  lines: {
    orderBy: { sortOrder: 'asc' },
    include: {
      activityType: { select: { id: true, name: true, localName: true, icon: true } },
      zone: { select: { id: true, name: true, localName: true, crop: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.ActivityInclude;

export type ActivityRecord = Prisma.ActivityGetPayload<{ include: typeof ACTIVITY_INCLUDE }>;

export interface CreateActivityInput {
  farmId: string;
  activityDate: Date;
  description?: string;
  clientId?: string;
  workerId?: string;
  otherWorker?: string;
  createdBy?: string;
  latitude?: number;
  longitude?: number;
  lines: {
    activityTypeId: bigint;
    zoneId?: bigint;
    workerCount: number;
    hoursEach: number;
    notes?: string;
  }[];
  photos: PhotoRow[];
}

export interface ActivityFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  zoneId?: bigint;
  activityTypeId?: bigint;
  workerId?: string;
}

/** SQL key and label per report grouping (fixed fragments, never user text). */
const LABOUR_GROUP_SQL: Record<ReportGroup, { key: Prisma.Sql; label: Prisma.Sql }> = {
  zone: { key: Prisma.sql`'zone:' || COALESCE(z.id::text, 'none')`, label: Prisma.sql`COALESCE(z.name, 'No zone')` },
  crop: { key: Prisma.sql`'crop:' || COALESCE(c.id::text, 'none')`, label: Prisma.sql`COALESCE(c.name, 'No crop')` },
  activityType: { key: Prisma.sql`'type:' || t.id::text`, label: Prisma.sql`t.name` },
  worker: {
    // A temporary hire ("Other") is grouped by the name typed, not as the member who entered it.
    key: Prisma.sql`'by:' || COALESCE(w.id::text, 'other:' || lower(trim(a.other_worker)), p.id::text, 'unknown')`,
    label: Prisma.sql`COALESCE(w.name, trim(a.other_worker), p.full_name, p.email, 'Unknown')`,
  },
  month: { key: Prisma.sql`'month:' || to_char(a.activity_date, 'YYYY-MM')`, label: Prisma.sql`to_char(a.activity_date, 'YYYY-MM')` },
};

/** Data access for the work log. No rules here. */
@Injectable()
export class ActivitiesRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: CreateActivityInput) {
    return this.prisma.activity.create({
      data: {
        farmId: input.farmId,
        activityDate: input.activityDate,
        description: input.description,
        clientId: input.clientId,
        workerId: input.workerId,
        otherWorker: input.otherWorker,
        createdBy: input.createdBy,
        latitude: input.latitude,
        longitude: input.longitude,
        lines: {
          create: input.lines.map((l, i) => ({ ...l, sortOrder: i })),
        },
        photos: {
          create: input.photos.map(photoColumns),
        },
      },
      include: ACTIVITY_INCLUDE,
    });
  }

  /**
   * Changes an entry in one statement: `lines`, when given, replace all of
   * its lines (old ones deleted, new ones created in order).
   */
  update(
    id: bigint,
    data: { activityDate?: Date; description?: string | null; lines?: CreateActivityInput['lines'] },
    expected?: number,
  ) {
    return this.prisma.activity.update({
      where: versionedWhere(id, expected),
      data: {
        version: { increment: 1 },
        activityDate: data.activityDate,
        description: data.description,
        lines: data.lines && {
          deleteMany: {},
          create: data.lines.map((l, i) => ({ ...l, sortOrder: i })),
        },
      },
      include: ACTIVITY_INCLUDE,
    });
  }

  /** What an entry holds now: its description and how many lines and photos. */
  contents(id: bigint) {
    return this.prisma.activity.findUnique({
      where: { id },
      select: { description: true, _count: { select: { lines: true, photos: true } } },
    });
  }

  findById(farmId: string, id: bigint) {
    return this.prisma.activity.findFirst({ where: { id, farmId }, select: { id: true, workerId: true, createdAt: true } });
  }

  /** Lines and photos go with it (cascade). */
  delete(farmId: string, id: bigint) {
    return this.prisma.$transaction([
      this.prisma.activity.delete({ where: { id } }),
      ...noteDeletion(this.prisma, farmId, 'activity', id),
    ]);
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.activity.findUnique({
      where: { farmId_clientId: { farmId, clientId } },
      include: ACTIVITY_INCLUDE,
    });
  }

  /** Which of these activity-type ids belong to the farm. */
  async existingActivityTypeIds(farmId: string, ids: bigint[]) {
    const rows = await this.prisma.activityType.findMany({
      where: { farmId, id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** Which of these zone ids belong to the farm. */
  async existingZoneIds(farmId: string, ids: bigint[]) {
    const rows = await this.prisma.zone.findMany({
      where: { farmId, id: { in: ids } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** Whether this worker belongs to the farm. */
  async workerInFarm(farmId: string, workerId: string) {
    const row = await this.prisma.worker.findFirst({ where: { id: workerId, farmId }, select: { id: true } });
    return row !== null;
  }

  /** Newest first; `after` continues a page (keyset on date, id). */
  list(filter: ActivityFilter, take: number, after?: PageCursor) {
    return this.prisma.activity.findMany({
      where: { ...this.where(filter), ...afterCursor('activityDate', after) },
      orderBy: [{ activityDate: 'desc' }, { id: 'desc' }],
      take,
      include: ACTIVITY_INCLUDE,
    });
  }

  /** Oldest first, `take` entries after entry id `afterId` (exports page through everything). */
  exportPage(filter: ActivityFilter, take: number, afterId?: bigint) {
    return this.prisma.activity.findMany({
      where: this.where(filter),
      orderBy: [{ activityDate: 'asc' }, { id: 'asc' }],
      take,
      ...(afterId === undefined ? {} : { cursor: { id: afterId }, skip: 1 }),
      include: ACTIVITY_INCLUDE,
    });
  }

  /** How many entries match (entries without lines count too). */
  count(filter: ActivityFilter) {
    return this.prisma.activity.count({ where: this.where(filter) });
  }

  /**
   * Labour-hours (people × hours), lines and distinct entries per group,
   * added up by the database over `activity_lines`. Keys and labels as the
   * report always used: `zone:<id>|none`, `crop:<id>|none`, `type:<id>`,
   * `by:<worker or profile id>`, `month:YYYY-MM`. Takes the date and worker
   * filters (the labour report has no zone or type filter).
   */
  labourGroups(filter: ActivityFilter, groupBy: ReportGroup) {
    const g = LABOUR_GROUP_SQL[groupBy];
    const where = [Prisma.sql`a.farm_id = ${filter.farmId}::uuid`];
    if (filter.workerId !== undefined) where.push(Prisma.sql`a.worker_id = ${filter.workerId}::uuid`);
    if (filter.from) where.push(Prisma.sql`a.activity_date >= ${sqlDay(filter.from)}::date`);
    if (filter.to) where.push(Prisma.sql`a.activity_date <= ${sqlDay(filter.to)}::date`);
    return this.prisma.$queryRaw<{ key: string; label: string; labourHours: number; lineCount: number; entryCount: number }[]>`
      SELECT ${g.key} AS key, MIN(${g.label}) AS label,
             SUM(l.worker_count * l.hours_each)::float8 AS "labourHours",
             COUNT(*)::int AS "lineCount",
             COUNT(DISTINCT a.id)::int AS "entryCount"
      FROM activity_lines l
      JOIN activities a ON a.id = l.activity_id
      JOIN activity_types t ON t.id = l.activity_type_id
      LEFT JOIN zones z ON z.id = l.zone_id
      LEFT JOIN crops c ON c.id = z.crop_id
      LEFT JOIN workers w ON w.id = a.worker_id
      LEFT JOIN profiles p ON p.id = a.created_by
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY 1`; // by key only: "Ramu" and "ramu" (one temp hire) must be one group, one label
  }

  private where(f: ActivityFilter): Prisma.ActivityWhereInput {
    const lineFilter: Prisma.ActivityLineWhereInput = {};
    if (f.zoneId !== undefined) lineFilter.zoneId = f.zoneId;
    if (f.activityTypeId !== undefined) lineFilter.activityTypeId = f.activityTypeId;
    return {
      farmId: f.farmId,
      workerId: f.workerId,
      activityDate: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
      lines: Object.keys(lineFilter).length ? { some: lineFilter } : undefined,
    };
  }
}
