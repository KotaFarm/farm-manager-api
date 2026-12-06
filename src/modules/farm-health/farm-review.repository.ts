import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { ReviewStats } from './farm-review.logic';

/** `farm_health_reports.kind` of the monthly review (the weekly photo report is 'weekly'). */
const MONTHLY = 'monthly';

/** Data access for the monthly farm review. No rules here. */
@Injectable()
export class FarmReviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  farmsBySlug(slugs: string[]) {
    return this.prisma.farm.findMany({ where: { slug: { in: slugs }, isActive: true }, select: { id: true, slug: true } });
  }

  /** Every photo the farm has a note for (either purpose), and whether its answer is still coming. */
  notedPhotos(farmId: string) {
    return this.prisma.photoNote.findMany({ where: { farmId }, select: { kind: true, photoId: true, status: true } });
  }

  /** All finished photo notes, oldest photo first. */
  doneNotes(farmId: string) {
    return this.prisma.photoNote.findMany({
      where: { farmId, status: 'done' },
      orderBy: [{ photoDate: 'asc' }, { id: 'asc' }],
      select: { groupLabel: true, context: true, note: true },
    });
  }

  /** Dollars the review spent (or reserved) since `from`, all farms. */
  async spentSince(from: Date): Promise<number> {
    const [notes, reviews] = await Promise.all([
      this.prisma.photoNote.aggregate({ where: { purpose: 'review', createdAt: { gte: from } }, _sum: { costUsd: true } }),
      this.prisma.farmHealthReport.aggregate({ where: { kind: MONTHLY, createdAt: { gte: from } }, _sum: { costUsd: true } }),
    ]);
    return Number(notes._sum.costUsd ?? 0) + Number(reviews._sum.costUsd ?? 0);
  }

  pendingReviews() {
    return this.prisma.farmHealthReport.findMany({ where: { kind: MONTHLY, status: 'pending', batchId: { not: null } }, select: { id: true, farmId: true, batchId: true } });
  }

  /** The newest review of the farm that isn't failed (pending or done), if any since `from`. */
  reviewSince(farmId: string, from: Date) {
    return this.prisma.farmHealthReport.findFirst({
      where: { farmId, kind: MONTHLY, status: { in: ['pending', 'done'] }, createdAt: { gte: from } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true },
    });
  }

  latestDone(farmId: string) {
    return this.prisma.farmHealthReport.findFirst({
      where: { farmId, kind: MONTHLY, status: 'done' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, report: true, photos: true, createdAt: true, document: { select: { url: true } } },
    });
  }

  /** A review sent today. One per farm and day: a failed one from earlier today is reused. */
  addReview(data: { farmId: string; day: Date; batchId: string; photos: number; model: string; costUsd: number }) {
    const { day, ...rest } = data;
    const row = { ...rest, status: 'pending', report: Prisma.DbNull };
    return this.prisma.farmHealthReport.upsert({
      where: { farmId_kind_periodStart: { farmId: data.farmId, kind: MONTHLY, periodStart: day } },
      create: { ...row, kind: MONTHLY, periodStart: day },
      update: row,
    });
  }

  finishReview(id: bigint, data: { status: 'done' | 'failed'; report?: Prisma.InputJsonValue; costUsd: number }) {
    return this.prisma.farmHealthReport.update({ where: { id }, data });
  }

  /** The farm's records as totals (see ReviewStats): no names of people or customers. */
  async stats(farmId: string): Promise<ReviewStats> {
    const p = this.prisma;
    const [farm, range, harvests, sales, plantings, trees, work, soil] = await Promise.all([
      p.farm.findUnique({ where: { id: farmId }, select: { place: true, state: true, country: true, area: true, areaUnit: true } }),
      p.$queryRaw<{ from: string | null; to: string | null }[]>`
        SELECT to_char(MIN(d), 'YYYY-MM-DD') AS "from", to_char(MAX(d), 'YYYY-MM-DD') AS "to" FROM (
          SELECT harvest_date AS d FROM harvests WHERE farm_id = ${farmId}::uuid
          UNION ALL SELECT sale_date FROM sales WHERE farm_id = ${farmId}::uuid
          UNION ALL SELECT activity_date FROM activities WHERE farm_id = ${farmId}::uuid
          UNION ALL SELECT sow_date FROM plantings WHERE farm_id = ${farmId}::uuid
        ) x`,
      p.$queryRaw<ReviewStats['harvests']>`
        SELECT h.crop_id::text AS "cropId", c.name AS crop, to_char(h.harvest_date, 'YYYY-MM') AS month,
               SUM(h.weight_kg)::float8 AS kg, COUNT(*)::int AS pickings,
               COUNT(*) FILTER (WHERE h.quality = 'HIGH')::int AS high, COUNT(*) FILTER (WHERE h.quality = 'LOW')::int AS low
        FROM harvests h JOIN crops c ON c.id = h.crop_id
        WHERE h.farm_id = ${farmId}::uuid
        GROUP BY 1, 2, 3 ORDER BY 2, 3`,
      p.$queryRaw<ReviewStats['sales']>`
        SELECT s.crop_id::text AS "cropId", c.name AS crop, to_char(s.sale_date, 'YYYY-MM') AS month,
               SUM(s.quantity_kg)::float8 AS kg, SUM(s.amount_inr)::float8 AS inr, COUNT(*)::int AS sales,
               COUNT(DISTINCT s.customer_id)::int AS buyers
        FROM sales s LEFT JOIN crops c ON c.id = s.crop_id
        WHERE s.farm_id = ${farmId}::uuid
        GROUP BY 1, 2, 3 ORDER BY 2, 3`,
      p.$queryRaw<ReviewStats['plantings']>`
        SELECT pl.crop_id::text AS "cropId", c.name AS crop, z.name AS field, to_char(pl.sow_date, 'YYYY-MM-DD') AS sown, pl.method::text AS method,
               pl.status::text AS status, pl.seed_kg::float8 AS "seedKg", pl.saplings
        FROM plantings pl JOIN crops c ON c.id = pl.crop_id LEFT JOIN zones z ON z.id = pl.zone_id
        WHERE pl.farm_id = ${farmId}::uuid ORDER BY pl.sow_date`,
      p.$queryRaw<ReviewStats['trees']>`
        SELECT t.crop_id::text AS "cropId", c.name AS crop, z.name AS field, t.health::text AS health, COUNT(*)::int AS trees
        FROM trees t JOIN crops c ON c.id = t.crop_id LEFT JOIN zones z ON z.id = t.zone_id
        WHERE t.farm_id = ${farmId}::uuid GROUP BY 1, 2, 3, 4 ORDER BY 2, 3`,
      p.$queryRaw<ReviewStats['work']>`
        SELECT t.name AS type, to_char(a.activity_date, 'YYYY-MM') AS month, COUNT(DISTINCT a.id)::int AS entries
        FROM activities a JOIN activity_lines l ON l.activity_id = a.id JOIN activity_types t ON t.id = l.activity_type_id
        WHERE a.farm_id = ${farmId}::uuid GROUP BY 1, 2 ORDER BY 1, 2`,
      p.soilTest.findMany({
        where: { farmId },
        orderBy: [{ testedOn: 'asc' }, { id: 'asc' }],
        select: { kind: true, sample: true, testedOn: true, lab: true, values: true, units: true, report: true, zone: { select: { name: true } } },
      }),
    ]);
    return {
      farm: farm ?? { place: null, state: null, country: null, area: null, areaUnit: null },
      from: range[0]?.from ?? null,
      to: range[0]?.to ?? null,
      harvests,
      sales,
      plantings,
      trees,
      work,
      soilTests: soil.map((t) => ({
        kind: t.kind,
        sample: t.sample,
        field: t.zone?.name ?? null,
        testedOn: t.testedOn ? t.testedOn.toISOString().slice(0, 10) : null,
        lab: t.lab,
        values: t.values,
        units: t.units,
        report: t.report,
      })),
    };
  }
}
