import { Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import type { UsageBatchDto, UsageSummaryDto } from './dto/usage.dto';
import { UsageRepository, type UsageRow } from './usage.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Events are kept this long, then deleted. */
export const USAGE_KEEP_DAYS = 365;
/** A phone may send events it kept offline for up to this long. */
export const USAGE_LATE_DAYS = 30;
/** Default period for the summary. */
export const USAGE_DEFAULT_DAYS = 30;

/** App use: phones send screen visits and actions; Owners read a summary. */
@Injectable()
export class UsageService {
  constructor(private readonly repo: UsageRepository) {}

  /**
   * Saves a batch for the caller (a member or a worker). Events dated more
   * than a day ahead or older than `USAGE_LATE_DAYS` are dropped (a wrong
   * phone clock); the farm's events older than `USAGE_KEEP_DAYS` are pruned.
   */
  async record(ctx: FarmContext, dto: UsageBatchDto, now = new Date()): Promise<void> {
    const p = ctx.principal;
    const earliest = now.getTime() - USAGE_LATE_DAYS * DAY_MS;
    const latest = now.getTime() + DAY_MS;
    const rows: UsageRow[] = dto.events.flatMap((e) => {
      const at = new Date(e.at);
      if (at.getTime() < earliest || at.getTime() > latest) return [];
      return [
        {
          farmId: ctx.farmId,
          userId: p.kind === 'member' ? p.userId : null,
          workerId: p.kind === 'worker' ? p.workerId : null,
          clientId: e.id,
          kind: e.kind,
          name: e.name,
          screen: e.kind === 'action' ? (e.screen ?? null) : null,
          ms: e.kind === 'screen' ? (e.ms ?? null) : null,
          at,
          platform: dto.platform ?? null,
          appVersion: dto.appVersion ?? null,
        },
      ];
    });
    await Promise.all([
      rows.length ? this.repo.add(rows) : null,
      this.repo.prune(ctx.farmId, new Date(now.getTime() - USAGE_KEEP_DAYS * DAY_MS)),
    ]);
  }

  /** Who used the app in the last `days` days, and which screens and actions. */
  async summary(ctx: FarmContext, days = USAGE_DEFAULT_DAYS, now = new Date()): Promise<UsageSummaryDto> {
    const since = new Date(now.getTime() - days * DAY_MS);
    const [people, events] = await Promise.all([this.repo.people(ctx.farmId, since), this.repo.counts(ctx.farmId, since)]);
    return { days, since, people, events };
  }
}
