import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface UsageRow {
  farmId: string;
  userId: string | null;
  workerId: string | null;
  clientId: string;
  kind: string;
  name: string;
  screen: string | null;
  ms: number | null;
  at: Date;
  platform: string | null;
  appVersion: string | null;
}

/** Data access for app-use insights. No rules here. */
@Injectable()
export class UsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Adds the events; ones already saved (same farm and client id) are skipped. */
  add(rows: UsageRow[]) {
    return this.prisma.usageEvent.createMany({ data: rows, skipDuplicates: true });
  }

  /** Deletes the farm's events from before `before`. */
  prune(farmId: string, before: Date) {
    return this.prisma.usageEvent.deleteMany({ where: { farmId, at: { lt: before } } });
  }

  /** Per person: latest event, active days (India time), screens, actions, minutes on screens. */
  people(farmId: string, since: Date) {
    return this.prisma.$queryRaw<
      { key: string; label: string; kind: 'member' | 'worker'; lastAt: Date; activeDays: number; screens: number; actions: number; minutes: number }[]
    >`
      SELECT CASE WHEN u.user_id IS NOT NULL THEN 'member:' || u.user_id ELSE 'worker:' || u.worker_id END AS key,
             COALESCE(p.full_name, p.email, w.name, 'Unknown') AS label,
             CASE WHEN u.user_id IS NOT NULL THEN 'member' ELSE 'worker' END AS kind,
             MAX(u.at) AS "lastAt",
             COUNT(DISTINCT (u.at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date)::int AS "activeDays",
             COUNT(*) FILTER (WHERE u.kind = 'screen')::int AS screens,
             COUNT(*) FILTER (WHERE u.kind = 'action')::int AS actions,
             (COALESCE(SUM(u.ms), 0) / 60000.0)::float8 AS minutes
      FROM usage_events u
      LEFT JOIN profiles p ON p.id = u.user_id
      LEFT JOIN workers w ON w.id = u.worker_id
      WHERE u.farm_id = ${farmId}::uuid AND u.at >= ${since}
      GROUP BY 1, 2, 3
      ORDER BY 4 DESC`;
  }

  /** Per screen, and per action and the screen it was done on: how often, by how many people, minutes on it. */
  counts(farmId: string, since: Date) {
    return this.prisma.$queryRaw<{ kind: string; name: string; screen: string | null; count: number; people: number; minutes: number }[]>`
      SELECT u.kind, u.name, u.screen,
             COUNT(*)::int AS count,
             COUNT(DISTINCT COALESCE(u.user_id, u.worker_id))::int AS people,
             (COALESCE(SUM(u.ms), 0) / 60000.0)::float8 AS minutes
      FROM usage_events u
      WHERE u.farm_id = ${farmId}::uuid AND u.at >= ${since}
      GROUP BY 1, 2, 3
      ORDER BY 4 DESC, 2`;
  }
}

