import { Injectable } from '@nestjs/common';
import { PhotoSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Everything an activity is shown with. */
export const ACTIVITY_INCLUDE = {
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  photos: { orderBy: { sortOrder: 'asc' } },
  lines: {
    orderBy: { sortOrder: 'asc' },
    include: {
      activityType: { select: { id: true, name: true, localName: true, icon: true } },
      zone: { select: { id: true, name: true, crop: { select: { id: true, name: true } } } },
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
  photos: { url: string; source?: PhotoSource; caption?: string }[];
}

export interface ActivityFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  zoneId?: bigint;
  activityTypeId?: bigint;
  workerId?: string;
}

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
        createdBy: input.createdBy,
        latitude: input.latitude,
        longitude: input.longitude,
        lines: {
          create: input.lines.map((l, i) => ({ ...l, sortOrder: i })),
        },
        photos: {
          create: input.photos.map((p, i) => ({
            url: p.url,
            source: p.source ?? PhotoSource.EXTERNAL,
            caption: p.caption,
            sortOrder: i,
          })),
        },
      },
      include: ACTIVITY_INCLUDE,
    });
  }

  findById(farmId: string, id: bigint) {
    return this.prisma.activity.findFirst({ where: { id, farmId }, select: { id: true, workerId: true, createdAt: true } });
  }

  /** Lines and photos go with it (cascade). */
  delete(id: bigint) {
    return this.prisma.activity.delete({ where: { id } });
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

  list(filter: ActivityFilter, take: number, order: 'asc' | 'desc' = 'desc') {
    return this.prisma.activity.findMany({
      where: this.where(filter),
      orderBy: [{ activityDate: order }, { id: order }],
      take,
      include: ACTIVITY_INCLUDE,
    });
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
