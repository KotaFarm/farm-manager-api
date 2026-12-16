import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { FarmContext } from '../../common/auth/principal';
import { AiSpend } from '../../common/ai/ai-spend';
import { coded, codedStatus } from '../../common/http/api-error';
import { safePath } from '../../common/http/photo-links';
import { farmPhotoPrefix } from '../../common/utils/photos';
import { assistConfig } from '../assist/assist.config';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, isoDay, monthStartOf, weekStartOf } from '../farm-health/farm-health.logic';
import { toHarvestMonths } from '../harvests/harvest-months.logic';
import { HarvestsRepository } from '../harvests/harvests.repository';
import { PhotoSizesService } from '../uploads/photo-sizes.service';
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
import { pickCandidates, pickEstimateUsd, pickRequest, photoModel, toPicks, type Candidate } from './harvest-share.photos';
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
    private readonly sizes: PhotoSizesService,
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
    const estimate = model ? storyEstimateUsd(model) + (dto.photos ? pickEstimateUsd(photoModel()) : 0) : 0;
    const { id } = await this.repo.reserve({ farmId: farm.farmId, userId, kind: REPORT_KIND, costUsd: estimate });
    const used = await this.repo.reportsSince(farm.farmId, REPORT_KIND, weekStart(now));
    if (used > limit) {
      await this.repo.drop(id);
      throw codedStatus(429, 'REPORT_LIMIT', limitMessage(limit));
    }

    const aiOk = model ? await this.withinBudget(now) : false;
    const [{ story, ai, cost: wordsCost }, pics] = await Promise.all([
      this.words(facts, aiOk ? model : null),
      dto.photos && aiOk ? this.pictures(farm.farmId, facts, from, to) : { images: [], cost: 0 },
    ]);
    const cost = wordsCost + pics.cost;
    let url: string;
    try {
      const png = await renderCard({ facts, story, madeOn: today, ai }, pics.images);
      url = await this.uploads.saveFile(`${farm.farmId}/reports/harvest/${today.slice(0, 7)}/${randomUUID()}.png`, png, 'image/png');
    } catch (e) {
      // Not a report: it leaves the weekly count but keeps what Claude cost.
      await this.repo.settle(id, { costUsd: cost, kind: FAILED_KIND });
      throw e;
    }
    await this.repo.settle(id, { costUsd: cost });
    return { url, from, to, ...story, weightKg: facts.weightKg, ai, photos: pics.images.length, left: Math.max(0, limit - used), perWeek: limit };
  }

  /** Claude may be called: the overall cap and the form help's monthly budget both have room. */
  private async withinBudget(now: number): Promise<boolean> {
    // Only called with a model, so the form help is on.
    const cfg = assistConfig()!;
    const month = monthStartOf(istDay(now));
    const [left, spent] = await Promise.all([this.ai.leftSince(month), this.repo.assistSpentSince(month)]);
    // `spent` includes this report's own reserved estimate.
    return left > 0 && spent <= cfg.monthlyUsd;
  }

  /** Claude's words when allowed; plain words otherwise or when Claude fails. */
  private async words(facts: ShareFacts, model: string | null): Promise<{ story: Story; ai: boolean; cost: number }> {
    const plain = { story: plainStory(facts), ai: false, cost: 0 };
    if (!model) return plain;
    try {
      const msg = await this.claude.ask(storyRequest(model, facts));
      return { ...toStory(answerJson(msg), facts), cost: costUsd(msg.model, msg.usage, false) };
    } catch {
      return plain;
    }
  }

  /**
   * The best of the range's harvest photos: Claude Haiku looks at a few
   * small copies (a few per crop) and picks at most 3 good enough to share,
   * or none. The picked ones are drawn from the 1280 px copy (the tile when
   * that can't be had). Nothing when there are no photos or Claude fails.
   */
  private async pictures(farmId: string, facts: ShareFacts, from: string, to: string): Promise<{ images: { image: Buffer; caption: string }[]; cost: number }> {
    const none = { images: [], cost: 0 };
    const rows = await this.repo.harvestPhotos(farmId, new Date(from), new Date(to));
    const offered = pickCandidates(rows, facts.crops.map((c) => c.name))
      .map((c) => ({ ...c, path: storagePath(farmId, c.url) }))
      .filter((c): c is Candidate & { path: string } => c.path !== null);
    const tiles = await Promise.all(offered.map((c) => this.sizes.sized(c.path, '400').catch(() => null)));
    const shown = offered.map((c, i) => ({ ...c, tile: tiles[i] })).filter((c): c is typeof c & { tile: Buffer } => c.tile !== null);
    if (!shown.length) return none;
    let picks: number[];
    let cost: number;
    try {
      const msg = await this.claude.ask(pickRequest(photoModel(), shown.map((c) => ({ caption: c.caption, data: c.tile.toString('base64') }))));
      picks = toPicks(answerJson(msg), shown.length);
      cost = costUsd(msg.model, msg.usage, false);
    } catch {
      return none;
    }
    const images = await Promise.all(
      picks.map(async (i) => {
        const big = await this.sizes.sized(shown[i].path, '1280').catch(() => null);
        return { image: big ?? shown[i].tile, caption: shown[i].caption };
      }),
    );
    return { images, cost };
  }
}

/** The storage path of one of this farm's canonical photo addresses, or null for anything else. */
export function storagePath(farmId: string, url: string): string | null {
  const prefix = farmPhotoPrefix(farmId);
  if (!prefix || !url.startsWith(prefix)) return null;
  let rest: string;
  try {
    rest = decodeURI(url.slice(prefix.length));
  } catch {
    return null;
  }
  const path = `${farmId}/${rest}`;
  return safePath(path) ? path : null;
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
