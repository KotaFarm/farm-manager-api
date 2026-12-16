import { Injectable } from '@nestjs/common';
import { PhotoSource, Prisma } from '@prisma/client';
import { NOT_VIDEO } from '../../common/utils/videos';
import { PrismaService } from '../../prisma/prisma.service';
import type { PhotoRow } from './harvest-share.photos';

/** `farm_health_reports.kind` of saved harvest reports starts with this (`cacheKind`). */
const SAVED_PREFIX = 'harvest-share:';
/** Saved reports listed at most. */
const SAVED_LIST = 100;
/** Photos looked at for a report at most (newest first); the API then offers Claude a few per crop. */
const PHOTO_ROWS = 300;

/** Data access for shareable harvest reports. No rules here. */
@Injectable()
export class HarvestShareRepository {
  constructor(private readonly prisma: PrismaService) {}

  farm(farmId: string) {
    return this.prisma.farm.findUnique({ where: { id: farmId }, select: { name: true, slug: true } });
  }

  /** Kilograms harvested from `from` to `to` (both days counted). */
  async weightBetween(farmId: string, from: Date, to: Date): Promise<number> {
    const r = await this.prisma.harvest.aggregate({ where: { farmId, harvestDate: { gte: from, lte: to } }, _sum: { weightKg: true } });
    return Number(r._sum.weightKg ?? 0);
  }

  /** Harvest photos of the range in our own storage (never Drive links, videos or voice notes), newest first. */
  harvestPhotos(farmId: string, from: Date, to: Date): Promise<PhotoRow[]> {
    return this.prisma.harvestPhoto.findMany({
      where: { source: PhotoSource.SUPABASE, ...NOT_VIDEO, harvest: { farmId, harvestDate: { gte: from, lte: to } } },
      select: { id: true, url: true, harvest: { select: { id: true, harvestDate: true, crop: { select: { name: true } } } } },
      orderBy: [{ harvest: { harvestDate: 'desc' } }, { id: 'desc' }],
      take: PHOTO_ROWS,
    });
  }

  /** The saved report for this range and photo choice (`kind` names both; see `cacheKind`). */
  cachedReport(farmId: string, kind: string, from: Date) {
    return this.prisma.farmHealthReport.findUnique({ where: { farmId_kind_periodStart: { farmId, kind, periodStart: from } }, select: { report: true } });
  }

  /**
   * Keep the latest report for this range and photo choice. Its cost stays
   * 0 here: the report's `assist_calls` row already counts it (the overall
   * AI cap adds both tables).
   */
  saveCached(farmId: string, kind: string, from: Date, report: Prisma.InputJsonValue) {
    const data = { report, status: 'done', photos: 0, model: 'harvest-share', costUsd: 0 };
    return this.prisma.farmHealthReport.upsert({
      where: { farmId_kind_periodStart: { farmId, kind, periodStart: from } },
      create: { farmId, kind, periodStart: from, ...data },
      update: data,
      select: { id: true },
    });
  }

  /** The farm's saved reports, latest first (at most `SAVED_LIST`). */
  savedReports(farmId: string) {
    return this.prisma.farmHealthReport.findMany({
      where: { farmId, kind: { startsWith: SAVED_PREFIX } },
      orderBy: { updatedAt: 'desc' },
      take: SAVED_LIST,
      select: { id: true, report: true },
    });
  }

  /** One of the farm's saved reports. */
  savedReport(farmId: string, id: bigint) {
    return this.prisma.farmHealthReport.findFirst({ where: { id, farmId, kind: { startsWith: SAVED_PREFIX } }, select: { id: true, report: true } });
  }

  deleteSaved(id: bigint) {
    return this.prisma.farmHealthReport.delete({ where: { id }, select: { id: true } });
  }

  /** The farm's reports since `from` (`kind` = a report; failed ones are filed under another kind). */
  reportsSince(farmId: string, kind: string, from: Date) {
    return this.prisma.assistCall.count({ where: { farmId, kind, createdAt: { gte: from } } });
  }

  /** Dollars Claude's form help and reports spent since `from`, all farms (they share ASSIST_MONTHLY_USD). */
  async assistSpentSince(from: Date): Promise<number> {
    const r = await this.prisma.assistCall.aggregate({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } });
    return Number(r._sum.costUsd ?? 0);
  }

  /** Counted before anything else, so reports asked for at once can't slip past the weekly limit. */
  reserve(data: { farmId: string; userId: string; kind: string; costUsd: number }) {
    return this.prisma.assistCall.create({ data, select: { id: true } });
  }

  /** The real cost once known; `kind` changes when the report failed (it then stays out of the weekly count). */
  settle(id: bigint, data: { costUsd: number; kind?: string }) {
    return this.prisma.assistCall.update({ where: { id }, data, select: { id: true } });
  }

  /** A refused request (over the weekly limit) leaves no row behind. */
  drop(id: bigint) {
    return this.prisma.assistCall.delete({ where: { id }, select: { id: true } });
  }
}
