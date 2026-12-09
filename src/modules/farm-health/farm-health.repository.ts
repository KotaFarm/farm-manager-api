import { Injectable } from '@nestjs/common';
import { PhotoSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NOT_VIDEO } from '../../common/utils/videos';

const NAME = { select: { id: true, name: true } } as const;
/** Only photos in our own storage (Claude opens them through our signed links), never videos. */
const OURS = { source: PhotoSource.SUPABASE, ...NOT_VIDEO } as const;

export interface NewPhotoNote {
  farmId: string;
  kind: string;
  photoId: bigint;
  url: string;
  photoDate: Date;
  weekStart: Date;
  groupKey: string;
  groupLabel: string;
  context: Prisma.InputJsonValue;
  batchId: string;
  costUsd: number;
  /** "weekly" (default) or "review": each has its own monthly cap. */
  purpose?: 'weekly' | 'review';
}

/** Data access for the weekly farm health report. No rules here. */
/** `farm_health_reports.kind` of the weekly photo report (the monthly review is 'monthly'). */
const WEEKLY = 'weekly';

@Injectable()
export class FarmHealthRepository {
  constructor(private readonly prisma: PrismaService) {}

  farmsBySlug(slugs: string[]) {
    return this.prisma.farm.findMany({ where: { slug: { in: slugs }, isActive: true }, select: { id: true, slug: true } });
  }

  /** Photos from entries dated from..to (inclusive), with what they are of. */
  candidates(farmId: string, from: Date, to: Date) {
    const day = { gte: from, lte: to };
    return Promise.all([
      this.prisma.activityPhoto.findMany({
        where: { ...OURS, activity: { farmId, activityDate: day } },
        select: {
          id: true, url: true, caption: true,
          activity: {
            select: {
              id: true, activityDate: true, description: true,
              lines: { orderBy: { sortOrder: 'asc' }, select: { zone: NAME, activityType: { select: { name: true } } } },
            },
          },
        },
      }),
      this.prisma.harvestPhoto.findMany({
        where: { ...OURS, harvest: { farmId, harvestDate: day } },
        select: {
          id: true, url: true,
          harvest: { select: { id: true, harvestDate: true, notes: true, weightKg: true, crop: NAME } },
        },
      }),
      this.prisma.photo.findMany({
        where: { farmId, ...OURS, OR: [{ planting: { sowDate: day } }, { treeCheck: { checkDate: day } }] },
        select: {
          id: true, url: true, caption: true,
          planting: { select: { id: true, sowDate: true, notes: true, crop: NAME, zone: NAME } },
          treeCheck: { select: { id: true, checkDate: true, notes: true, tree: { select: { tag: true, crop: NAME, zone: NAME } } } },
        },
      }),
    ]);
  }

  /** Notes for photos of weeks from `weekStart` on. */
  notesSince(farmId: string, weekStart: Date) {
    return this.prisma.photoNote.findMany({
      where: { farmId, weekStart: { gte: weekStart } },
      select: { kind: true, photoId: true, weekStart: true, groupKey: true, status: true },
    });
  }

  /** Batches still waiting for answers, all farms. */
  async pendingBatches(): Promise<string[]> {
    const rows = await this.prisma.photoNote.findMany({
      where: { status: 'pending', batchId: { not: null } },
      distinct: ['batchId'],
      select: { batchId: true },
    });
    return rows.map((r) => r.batchId as string);
  }

  addNotes(rows: NewPhotoNote[]) {
    return this.prisma.photoNote.createMany({
      data: rows.map((r) => ({ ...r, status: 'pending' })),
      skipDuplicates: true,
    });
  }

  /** One photo's answer is in. */
  finishNote(batchId: string, kind: string, photoId: bigint, data: { status: 'done' | 'failed'; note?: Prisma.InputJsonValue; costUsd: number }) {
    return this.prisma.photoNote.updateMany({ where: { batchId, kind, photoId }, data });
  }

  /** Answers that never came (a batch Anthropic dropped): free their reservation. */
  failBatch(batchId: string) {
    return this.prisma.photoNote.updateMany({ where: { batchId, status: 'pending' }, data: { status: 'failed', costUsd: 0 } });
  }

  /** Dollars the weekly report spent (or reserved) since `from`, all farms (the farm review counts its own). */
  async spentSince(from: Date): Promise<number> {
    const [notes, reports] = await Promise.all([
      this.prisma.photoNote.aggregate({ where: { purpose: 'weekly', createdAt: { gte: from } }, _sum: { costUsd: true } }),
      this.prisma.farmHealthReport.aggregate({ where: { kind: WEEKLY, createdAt: { gte: from } }, _sum: { costUsd: true } }),
    ]);
    return Number(notes._sum.costUsd ?? 0) + Number(reports._sum.costUsd ?? 0);
  }

  /** A week's notes, oldest photo first. */
  weekNotes(farmId: string, weekStart: Date) {
    return this.prisma.photoNote.findMany({
      where: { farmId, weekStart },
      orderBy: [{ photoDate: 'asc' }, { id: 'asc' }],
      select: { status: true, groupKey: true, groupLabel: true, url: true, context: true, note: true },
    });
  }

  report(farmId: string, weekStart: Date) {
    return this.prisma.farmHealthReport.findUnique({ where: { farmId_kind_periodStart: { farmId, kind: WEEKLY, periodStart: weekStart } } });
  }

  latestReport(farmId: string) {
    return this.prisma.farmHealthReport.findFirst({ where: { farmId, kind: WEEKLY }, orderBy: { periodStart: 'desc' } });
  }

  reportWeeks(farmId: string, take: number) {
    return this.prisma.farmHealthReport.findMany({
      where: { farmId, kind: WEEKLY },
      orderBy: { periodStart: 'desc' },
      take,
      select: { periodStart: true },
    });
  }

  saveReport({ weekStart, ...data }: { farmId: string; weekStart: Date; report: Prisma.InputJsonValue; photos: number; model: string; costUsd: number }) {
    return this.prisma.farmHealthReport.create({ data: { ...data, kind: WEEKLY, periodStart: weekStart } });
  }
}
