import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import { photoLinkConfig } from '../../common/http/photo-links';
import { reportError } from '../../common/monitoring/errors';
import { AiSpend } from '../../common/ai/ai-spend';
import { ClaudeClient } from './claude.client';
import { farmReviewConfig, type FarmReviewConfig } from './farm-health.config';
import { costUsd, isoDay, istDay, monthStartOf, photoEstimateUsd, photoRequest, weekStartOf, type PhotoContext, type PhotoNoteBody } from './farm-health.logic';
import { FarmHealthRepository, type NewPhotoNote } from './farm-health.repository';
import { FarmHealthService, fromHarvest, fromRecord, fromWork, signedImageUrl, type Candidate } from './farm-health.service';
import { cropIdsIn, groupPhotoNotes, reviewEstimateUsd, reviewRequest, toReview, type ReviewBody } from './farm-review.logic';
import { FarmReviewRepository } from './farm-review.repository';

/** All of the farm's photos: from the first day to far ahead. */
const ALL_TIME = { from: new Date('2000-01-01'), to: new Date('2100-01-01') };
/** Most a single run may be told to spend (`maxUsd`), whatever is asked. */
export const MAX_RUN_USD = 40;

export interface ReviewRunOptions {
  /** This run's spending limit, in place of what is left of FARM_REVIEW_MONTHLY_USD (at most MAX_RUN_USD). */
  maxUsd?: number;
  /** Photos looked at per entry, in place of FARM_REVIEW_PER_ENTRY. */
  perEntry?: number;
  /** Write a review even if this month already has one. */
  force?: boolean;
}

export interface ReviewRunSummary {
  enabled: boolean;
  photoAnswersSaved: number;
  reviewsSaved: number;
  /** Per farm: what this run did. */
  farms: { slug: string; step: 'waiting' | 'photos sent' | 'review sent' | 'up to date' | 'over budget' | 'error'; photos?: number }[];
  budgetLeftUsd: number;
}

/**
 * The monthly farm review: Claude's all-time look at the farm's records and
 * photos, with one short line per crop for the app. Vercel cron calls it
 * daily; it does nothing once this month's review is written. A month runs:
 *  1. new photos (not yet looked at by the weekly report or an earlier
 *     review) go to Claude in one half-price batch,
 *  2. once their answers are in, the review goes as one batch request
 *     (records as totals + photo notes grouped by place and month),
 *  3. the next run saves it.
 * Spend is capped by FARM_REVIEW_MONTHLY_USD (its own cap, apart from the
 * weekly report's); a run started by hand may pass `maxUsd` (≤ MAX_RUN_USD).
 */
@Injectable()
export class FarmReviewService {
  constructor(
    private readonly repo: FarmReviewRepository,
    private readonly healthRepo: FarmHealthRepository,
    private readonly health: FarmHealthService,
    private readonly claude: ClaudeClient,
    private readonly ai: AiSpend,
  ) {}

  async run(opts: ReviewRunOptions = {}, now = Date.now(), cfg: FarmReviewConfig | null = farmReviewConfig()): Promise<ReviewRunSummary> {
    if (!cfg) return { enabled: false, photoAnswersSaved: 0, reviewsSaved: 0, farms: [], budgetLeftUsd: 0 };
    const today = istDay(now);
    const photoAnswersSaved = await this.health.collect();
    const reviewsSaved = await this.collectReviews();
    const month = monthStartOf(today);
    const [own, overallLeft] = await Promise.all([
      opts.maxUsd !== undefined ? Math.min(Math.max(0, opts.maxUsd), MAX_RUN_USD) : this.repo.spentSince(month).then((spent) => cfg.monthlyUsd - spent),
      this.ai.leftSince(month),
    ]);
    // Even a by-hand run never goes past the overall cap on all Claude features.
    const budget = { left: Math.min(own, overallLeft) };
    const perEntry = Math.max(1, Math.floor(opts.perEntry ?? cfg.perEntry));
    const farms: ReviewRunSummary['farms'] = [];
    for (const farm of await this.repo.farmsBySlug(cfg.farms)) {
      try {
        farms.push({ slug: farm.slug, ...(await this.step(farm.id, cfg.context[farm.slug] ?? null, cfg, perEntry, !!opts.force, today, now, month, budget)) });
      } catch (e) {
        await reportError(e);
        farms.push({ slug: farm.slug, step: 'error' });
      }
    }
    return { enabled: true, photoAnswersSaved, reviewsSaved, farms, budgetLeftUsd: Math.round(budget.left * 10_000) / 10_000 };
  }

  /** Latest finished review of the farm (Owners and Managers), with `on`: whether reviews are written for it. */
  async view(ctx: FarmContext, cfg: FarmReviewConfig | null = farmReviewConfig()) {
    const [row, onFarms] = await Promise.all([
      this.repo.latestDone(ctx.farmId),
      cfg ? this.repo.farmsBySlug(cfg.farms) : Promise.resolve([] as { id: string }[]),
    ]);
    return {
      on: onFarms.some((f) => f.id === ctx.farmId),
      review: row
        ? {
            id: row.id,
            createdAt: row.createdAt,
            photos: row.photos,
            // Its readable copy in Documents (signed on the way out like every file), when filed.
            documentUrl: row.document?.url ?? null,
            ...(row.report as unknown as ReviewBody),
            status: (row.report as unknown as Partial<ReviewBody>).status ?? [],
          }
        : null,
    };
  }

  /** Saves every review whose batch has ended. */
  private async collectReviews(): Promise<number> {
    let saved = 0;
    for (const r of await this.repo.pendingReviews()) {
      try {
        const answers = await this.claude.batchAnswers(r.batchId as string);
        if (!answers) continue;
        const msg = answers[0]?.message ?? null;
        const body = msg ? toReview(msg, cropIdsIn(await this.repo.stats(r.farmId))) : null;
        const cost = msg ? costUsd(msg.model, msg.usage, true) : 0;
        await this.repo.finishReview(r.id, {
          status: body ? 'done' : 'failed',
          report: body ? (body as unknown as Prisma.InputJsonValue) : undefined,
          costUsd: cost,
        });
        if (body) saved += 1;
        else await reportError(new Error(`Farm review ${r.id} came back unreadable (${msg?.stop_reason ?? 'no answer'})`));
      } catch (e) {
        await reportError(e);
      }
    }
    return saved;
  }

  private async step(
    farmId: string,
    about: string | null,
    cfg: FarmReviewConfig,
    perEntry: number,
    force: boolean,
    today: Date,
    now: number,
    month: Date,
    budget: { left: number },
  ): Promise<{ step: ReviewRunSummary['farms'][number]['step']; photos?: number }> {
    const done = await this.repo.reviewSince(farmId, force ? today : month);
    if (done?.status === 'pending') return { step: 'waiting' };
    if (done) return { step: 'up to date' };

    const noted = await this.repo.notedPhotos(farmId);
    if (noted.some((n) => n.status === 'pending')) return { step: 'waiting' };

    // 1. Photos nobody has looked at yet.
    const sent = await this.sendPhotos(farmId, cfg, perEntry, today, now, budget, new Set(noted.map((n) => `${n.kind}-${n.photoId}`)));
    if (sent < 0) return { step: 'over budget' };
    if (sent > 0) return { step: 'photos sent', photos: sent };

    // 2. The review itself.
    if (budget.left < reviewEstimateUsd(cfg.model)) return { step: 'over budget' };
    const [stats, notes] = await Promise.all([this.repo.stats(farmId), this.repo.doneNotes(farmId)]);
    const photos = groupPhotoNotes(
      notes.map((n) => ({ groupLabel: n.groupLabel, context: n.context as unknown as PhotoContext, note: n.note as unknown as PhotoNoteBody })),
    );
    const est = reviewEstimateUsd(cfg.model);
    const batchId = await this.claude.submitBatch([{ customId: `review-${farmId}`, params: reviewRequest(cfg.model, isoDay(today), stats, photos, about) }]);
    budget.left -= est;
    await this.repo.addReview({ farmId, day: today, batchId, photos: notes.length, model: cfg.model, costUsd: est });
    return { step: 'review sent' };
  }

  /**
   * Sends photos not yet looked at, `perEntry` per entry, newest first, as
   * far as the budget goes. Returns how many were sent, or -1 when there
   * were some but no budget for even one.
   */
  private async sendPhotos(
    farmId: string,
    cfg: FarmReviewConfig,
    perEntry: number,
    today: Date,
    now: number,
    budget: { left: number },
    noted: Set<string>,
  ): Promise<number> {
    const links = photoLinkConfig();
    if (!links || !cfg.apiOrigin) return 0;
    const [work, harvests, records] = await this.healthRepo.candidates(farmId, ALL_TIME.from, ALL_TIME.to);
    const all: Candidate[] = [...work.map(fromWork), ...harvests.map(fromHarvest), ...records.map(fromRecord)]
      .filter((c) => c.photoDate.getTime() <= today.getTime())
      .sort((a, b) => b.photoDate.getTime() - a.photoDate.getTime() || Number(b.photoId - a.photoId));

    // Photos already looked at count toward their entry's share.
    const perEntryCount = new Map<string, number>();
    const bump = (entry: string) => perEntryCount.set(entry, (perEntryCount.get(entry) ?? 0) + 1);
    for (const c of all) if (noted.has(`${c.kind}-${c.photoId}`)) bump(c.entry);
    const est = photoEstimateUsd(cfg.model);
    const picked: { c: Candidate; imageUrl: string }[] = [];
    let wanted = 0;
    for (const c of all) {
      if (noted.has(`${c.kind}-${c.photoId}`) || (perEntryCount.get(c.entry) ?? 0) >= perEntry) continue;
      const imageUrl = signedImageUrl(c.url, links, cfg.apiOrigin, now);
      if (!imageUrl) continue;
      wanted += 1;
      if (budget.left < est) break;
      bump(c.entry);
      budget.left -= est;
      picked.push({ c, imageUrl });
    }
    if (!picked.length) return wanted ? -1 : 0;

    const batchId = await this.claude.submitBatch(
      picked.map((p) => ({ customId: `${p.c.kind}-${p.c.photoId}`, params: photoRequest(cfg.model, p.imageUrl, p.c.context) })),
    );
    const rows: NewPhotoNote[] = picked.map(({ c }) => ({
      farmId,
      kind: c.kind,
      photoId: c.photoId,
      url: c.url,
      photoDate: c.photoDate,
      weekStart: weekStartOf(c.photoDate),
      groupKey: c.groupKey,
      groupLabel: c.groupLabel,
      context: c.context as unknown as Prisma.InputJsonValue,
      batchId,
      costUsd: est,
      purpose: 'review',
    }));
    await this.healthRepo.addNotes(rows);
    return picked.length;
  }
}
