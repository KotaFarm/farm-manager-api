import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { CountRow } from './top-updaters.logic';

/** Copies, imports and demo rows: not anyone's update in the app. */
const NOT_IMPORTED = (alias: string) =>
  Prisma.raw(
    `(${alias}.client_id IS NULL OR (${alias}.client_id NOT LIKE 'appsheet:%' AND ${alias}.client_id NOT LIKE 'sheet:%' AND ${alias}.client_id NOT LIKE 'demo:%'))`,
  );

/** Data access for the weekly top updater. No rules here. */
@Injectable()
export class TopUpdatersRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Per person and kind: the entries they saved with a day in `from`..`to`,
   * saved before `savedBefore`, counting at most one per kind, place and
   * day (`COUNT(DISTINCT (day, place))`: ten harvests of one crop on one day
   * count once). The person is the member who saved it (`created_by`), else
   * the worker who saved it themselves. Place: work = the first line's
   * field, photo update = its caption (the field), harvest = crop, sale =
   * crop and buyer, tree check = tree, planting = crop and field, task = the
   * task (done by `done_by`). Edits make no row, deleted entries are gone,
   * AppSheet copies and demo rows are left out. One query.
   */
  counts(farmId: string, from: Date, to: Date, savedBefore: Date) {
    return this.prisma.$queryRaw<CountRow[]>`
      WITH e AS (
        SELECT CASE WHEN a.created_by IS NOT NULL THEN 'm:' || a.created_by ELSE 'w:' || a.worker_id END AS who,
               CASE WHEN NOT EXISTS (SELECT 1 FROM activity_lines l WHERE l.activity_id = a.id)
                     AND EXISTS (SELECT 1 FROM activity_photos p WHERE p.activity_id = a.id) THEN 'photo' ELSE 'work' END AS kind,
               a.activity_date AS day,
               COALESCE((SELECT MIN(l.zone_id)::text FROM activity_lines l WHERE l.activity_id = a.id),
                        (SELECT MIN(p.caption) FROM activity_photos p WHERE p.activity_id = a.id), '') AS place
        FROM activities a
        WHERE a.farm_id = ${farmId}::uuid AND a.activity_date BETWEEN ${from}::date AND ${to}::date AND a.created_at < ${savedBefore} AND ${NOT_IMPORTED('a')}
        UNION ALL
        SELECT CASE WHEN h.created_by IS NOT NULL THEN 'm:' || h.created_by ELSE 'w:' || h.worker_id END, 'harvest', h.harvest_date, h.crop_id::text
        FROM harvests h
        WHERE h.farm_id = ${farmId}::uuid AND h.harvest_date BETWEEN ${from}::date AND ${to}::date AND h.created_at < ${savedBefore} AND ${NOT_IMPORTED('h')}
        UNION ALL
        SELECT 'm:' || s.created_by, 'sale', s.sale_date,
               COALESCE(s.crop_id::text, '') || ':' || COALESCE(s.customer_id::text, CASE WHEN s.market THEN 'market' ELSE 'walk-in' END)
        FROM sales s
        WHERE s.farm_id = ${farmId}::uuid AND s.sale_date BETWEEN ${from}::date AND ${to}::date AND s.created_at < ${savedBefore} AND ${NOT_IMPORTED('s')}
        UNION ALL
        SELECT CASE WHEN t.created_by IS NOT NULL THEN 'm:' || t.created_by ELSE 'w:' || t.worker_id END, 'tree', t.check_date, t.tree_id::text
        FROM tree_checks t
        WHERE t.farm_id = ${farmId}::uuid AND t.check_date BETWEEN ${from}::date AND ${to}::date AND t.created_at < ${savedBefore} AND ${NOT_IMPORTED('t')}
        UNION ALL
        SELECT CASE WHEN p.created_by IS NOT NULL THEN 'm:' || p.created_by ELSE 'w:' || p.worker_id END, 'planting', p.sow_date,
               p.crop_id::text || ':' || COALESCE(p.zone_id::text, '')
        FROM plantings p
        WHERE p.farm_id = ${farmId}::uuid AND p.sow_date BETWEEN ${from}::date AND ${to}::date AND p.created_at < ${savedBefore} AND ${NOT_IMPORTED('p')}
        UNION ALL
        SELECT 'm:' || k.done_by, 'task', k.done_on, k.id::text
        FROM tasks k
        WHERE k.farm_id = ${farmId}::uuid AND k.done_on BETWEEN ${from}::date AND ${to}::date AND k.done_at < ${savedBefore}
      )
      SELECT who, kind, COUNT(DISTINCT (day, place))::int AS n
      FROM e
      WHERE who IS NOT NULL
      GROUP BY who, kind`;
  }

  /** The farm's active workers among these ids. */
  workers(farmId: string, ids: string[]) {
    return this.prisma.worker.findMany({
      where: { farmId, active: true, id: { in: ids } },
      select: { id: true, name: true },
    });
  }

  /** Members of the farm among these profile ids whose role is one of `roles`. */
  members(farmId: string, userIds: string[], roles: string[]) {
    return this.prisma.farmMembership.findMany({
      where: { farmId, userId: { in: userIds }, role: { in: roles } },
      select: { user: { select: { id: true, fullName: true, email: true } } },
    });
  }

  /** Add or move this phone to the worker (a phone that had an Owner or Manager on it stops getting their news). */
  async saveDevice(d: { workerId: string; farmId: string; token: string; platform: string }) {
    await this.prisma.pushDevice.deleteMany({ where: { token: d.token } });
    return this.prisma.workerPushDevice.upsert({
      where: { token: d.token },
      create: d,
      update: { workerId: d.workerId, farmId: d.farmId, platform: d.platform },
      select: { token: true, platform: true },
    });
  }

  /** Forget this worker's phone. */
  deleteDevice(workerId: string, token: string) {
    return this.prisma.workerPushDevice.deleteMany({ where: { workerId, token } });
  }

  /** Forget phones Expo says no longer have the app. */
  deleteTokens(tokens: string[]) {
    return this.prisma.workerPushDevice.deleteMany({ where: { token: { in: tokens } } });
  }

  /** Phones of active workers not yet sent this week's message (`monday`). */
  devicesToCheer(monday: Date) {
    return this.prisma.workerPushDevice.findMany({
      where: { OR: [{ cheeredOn: null }, { cheeredOn: { not: monday } }], worker: { active: true } },
      select: { id: true, token: true, farmId: true, workerId: true, worker: { select: { name: true } } },
      orderBy: { id: 'asc' },
    });
  }

  /** Mark these phones as sent this week's message. */
  markCheered(ids: bigint[], monday: Date) {
    return this.prisma.workerPushDevice.updateMany({ where: { id: { in: ids } }, data: { cheeredOn: monday } });
  }
}
