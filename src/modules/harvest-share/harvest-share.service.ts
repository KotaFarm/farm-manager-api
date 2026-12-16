import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { FarmContext } from '../../common/auth/principal';
import { AiSpend } from '../../common/ai/ai-spend';
import { coded, codedStatus } from '../../common/http/api-error';
import { assistConfig } from '../assist/assist.config';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, isoDay, monthStartOf, weekStartOf } from '../farm-health/farm-health.logic';
import { toHarvestMonths } from '../harvests/harvest-months.logic';
import { HarvestsRepository } from '../harvests/harvests.repository';
import { UploadsService } from '../uploads/uploads.service';
import { renderCard } from './harvest-share.card';
import {
  FAILED_KIND,
  MAX_RANGE_DAYS,
  REPORT_KIND,
  perWeek,
  plainStory,
  previousRange,
  rangeDays,
  storyEstimateUsd,
  storyRequest,
  toShareFacts,
  toStory,
  type ShareFacts,
  type Story,
} from './harvest-share.logic';
import { HarvestShareRepository } from './harvest-share.repository';
import type { HarvestShareDto } from './dto/harvest-share.dto';

const IST_MS = 330 * 60_000;
const WEEK = 7 * 86_400_000;

export const NO_HARVESTS_MESSAGE = 'No harvests between these days. Pick other days.';
export const limitMessage = (n: number) =>
  n ? `Your farm has made ${n} harvest reports this week. You can make more from Monday.` : 'Harvest reports are off for this farm.';

/**
 * Shareable harvest reports (Gagan, Dec 2026): a picture of a date range's
 * harvests that anyone can share. The numbers come from the database;
 * Claude writes the title, headline and highlights when the farm has the
 * form help on (`ASSIST_FARMS`, same key and monthly budget), plain words
 * otherwise. At most `HARVEST_SHARE_PER_WEEK` (10) per farm a week.
 */
@Injectable()
export class HarvestShareService {
  constructor(
    private readonly repo: HarvestShareRepository,
    private readonly harvests: HarvestsRepository,
    private readonly uploads: UploadsService,
    private readonly claude: ClaudeClient,
    private readonly ai: AiSpend,
  ) {}

  /** This week's count, so the app can say "7 of 10 left this week". */
  async status(farm: FarmContext, now = Date.now()) {
    const week = weekStart(now);
    const [used, slug] = await Promise.all([this.repo.reportsSince(farm.farmId, REPORT_KIND, week), this.repo.farm(farm.farmId)]);
    const limit = perWeek();
    return { perWeek: limit, used, left: Math.max(0, limit - used), resetsAt: new Date(week.getTime() + WEEK).toISOString(), ai: aiModel(slug?.slug) !== null };
  }

  async create(farm: FarmContext, dto: HarvestShareDto, now = Date.now()) {
    const { from, to } = dto;
    const today = isoDay(istDay(now));
    if (!validDay(from) || !validDay(to)) throw new BadRequestException('Pick real days.');
    if (from > to) throw new BadRequestException('The first day must be before the last day.');
    if (to > today) throw new BadRequestException("The last day can't be after today.");
    if (rangeDays(from, to) > MAX_RANGE_DAYS) throw new BadRequestException(`A report covers at most ${MAX_RANGE_DAYS} days.`);

    const prev = previousRange(from, to);
    const [farmRow, rows, allRows, previousKg] = await Promise.all([
      this.repo.farm(farm.farmId),
      this.harvests.monthGroups({ farmId: farm.farmId, from: new Date(from), to: new Date(to) }),
      this.harvests.monthGroups({ farmId: farm.farmId }),
      this.repo.weightBetween(farm.farmId, new Date(prev.from), new Date(prev.to)),
    ]);
    if (!rows.length) throw coded(BadRequestException, 'NO_HARVESTS', NO_HARVESTS_MESSAGE);
    const facts = toShareFacts({ farm: farmRow?.name ?? 'Our farm', from, to, rows, previousKg, allTime: toHarvestMonths(allRows) });

    // Counted first, then checked, so reports asked for at once can't pass the limit together.
    const model = aiModel(farmRow?.slug);
    const limit = perWeek();
    // @MembersOnly() on the route: always a member here.
    const userId = (farm.principal as { userId: string }).userId;
    const { id } = await this.repo.reserve({ farmId: farm.farmId, userId, kind: REPORT_KIND, costUsd: model ? storyEstimateUsd(model) : 0 });
    const used = await this.repo.reportsSince(farm.farmId, REPORT_KIND, weekStart(now));
    if (used > limit) {
      await this.repo.drop(id);
      throw codedStatus(429, 'REPORT_LIMIT', limitMessage(limit));
    }

    const { story, ai, cost } = await this.words(facts, model, now);
    let url: string;
    try {
      const png = await renderCard({ facts, story, madeOn: today, ai });
      url = await this.uploads.saveFile(`${farm.farmId}/reports/harvest/${today.slice(0, 7)}/${randomUUID()}.png`, png, 'image/png');
    } catch (e) {
      // Not a report: it leaves the weekly count but keeps what Claude cost.
      await this.repo.settle(id, { costUsd: cost, kind: FAILED_KIND });
      throw e;
    }
    await this.repo.settle(id, { costUsd: cost });
    return { url, from, to, ...story, weightKg: facts.weightKg, ai, left: Math.max(0, limit - used), perWeek: limit };
  }

  /** Claude's words when on and within budget; plain words otherwise or when Claude fails. */
  private async words(facts: ShareFacts, model: string | null, now: number): Promise<{ story: Story; ai: boolean; cost: number }> {
    const plain = { story: plainStory(facts), ai: false, cost: 0 };
    const cfg = assistConfig();
    if (!model || !cfg) return plain;
    const month = monthStartOf(istDay(now));
    const [left, spent] = await Promise.all([this.ai.leftSince(month), this.repo.assistSpentSince(month)]);
    // `spent` includes this report's own reserved estimate.
    if (left <= 0 || spent > cfg.monthlyUsd) return plain;
    try {
      const msg = await this.claude.ask(storyRequest(model, facts));
      return { ...toStory(answerJson(msg), facts), cost: costUsd(msg.model, msg.usage, false) };
    } catch {
      return plain;
    }
  }
}

/** Monday 00:00 India time of the week `now` is in. */
export function weekStart(now: number): Date {
  return new Date(weekStartOf(istDay(now)).getTime() - IST_MS);
}

/** A real calendar day (`2026-02-30` is not). */
export function validDay(d: string): boolean {
  const t = Date.parse(d);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** Claude's model when this farm has the form help on, else null. */
function aiModel(slug: string | undefined): string | null {
  const cfg = assistConfig();
  return cfg && slug && cfg.farms.includes(slug.toLowerCase()) ? cfg.model : null;
}
