import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/*
 * One cap on all Claude spending (Gagan, Dec 2026: "do we have a cap on
 * overall AI spending?"). Each feature keeps its own monthly cap
 * (ASSIST_MONTHLY_USD, FARM_HEALTH_MONTHLY_USD, FARM_REVIEW_MONTHLY_USD,
 * PHOTO_LABEL_MONTHLY_USD);
 * on top, every call checks this one before it is sent:
 *
 *   AI_MONTHLY_USD  all Claude features together, per calendar month (default 5)
 *
 * When an owner raises one feature's own cap above its default for a
 * month (December 2026: the all-time farm review at $15), the overall cap
 * rises by the same amount, so that approval isn't silently blocked, and
 * falls back when the feature's cap is set back.
 */

/** Each feature's own default cap (same as in its config). */
const FEATURE_DEFAULTS: [string, number][] = [
  ['ASSIST_MONTHLY_USD', 3],
  ['FARM_HEALTH_MONTHLY_USD', 2],
  ['FARM_REVIEW_MONTHLY_USD', 1.5],
  ['PHOTO_LABEL_MONTHLY_USD', 2],
];

export const AI_DEFAULT_MONTHLY_USD = 5;

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** The overall monthly cap, in dollars. */
export function aiMonthlyCapUsd(env: NodeJS.ProcessEnv = process.env): number {
  const raised = FEATURE_DEFAULTS.reduce((sum, [key, def]) => sum + Math.max(0, num(env[key], def) - def), 0);
  return num(env.AI_MONTHLY_USD, AI_DEFAULT_MONTHLY_USD) + raised;
}

/** What every Claude feature spent (or reserved) since `from`, all farms. */
@Injectable()
export class AiSpend {
  constructor(private readonly prisma: PrismaService) {}

  async since(from: Date): Promise<number> {
    const [assist, notes, reports, labels] = await Promise.all([
      this.prisma.assistCall.aggregate({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } }),
      this.prisma.photoNote.aggregate({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } }),
      this.prisma.farmHealthReport.aggregate({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } }),
      this.prisma.photoLabel.aggregate({ where: { lookedAt: { gte: from } }, _sum: { costUsd: true } }),
    ]);
    return [assist, notes, reports, labels].reduce((sum, r) => sum + Number(r._sum.costUsd ?? 0), 0);
  }

  /** Dollars left this month under the overall cap (never below 0). */
  async leftSince(from: Date, env: NodeJS.ProcessEnv = process.env): Promise<number> {
    return Math.max(0, aiMonthlyCapUsd(env) - (await this.since(from)));
  }
}
