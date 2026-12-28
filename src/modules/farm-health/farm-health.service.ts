import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import { photoLinkConfig, toSignedLinks, type PhotoLinkConfig } from '../../common/http/photo-links';
import { reportError } from '../../common/monitoring/errors';
import { AiSpend } from '../../common/ai/ai-spend';
import { ClaudeClient } from './claude.client';
import { farmHealthConfig, type FarmHealthConfig } from './farm-health.config';
import {
  addDays,
  answerJson,
  costUsd,
  isoDay,
  istDay,
  monthStartOf,
  photoEstimateUsd,
  photoRequest,
  reportEstimateUsd,
  reportRequest,
  scaleMismatches,
  toPhotoNote,
  toReport,
  weekStartOf,
  type PhotoContext,
  type PhotoNoteBody,
  type ReportGroupIn,
} from './farm-health.logic';
import { FarmHealthRepository, type NewPhotoNote } from './farm-health.repository';

/** The photo size Claude is shown: enough to see pests and scale digits, ~1,050 tokens. */
const CLAUDE_PHOTO_WIDTH = '1024';
/** Photos shown with each group in the app. */
const PHOTOS_PER_GROUP = 3;
/** Report weeks listed for the week picker. */
const WEEKS_LISTED = 12;

/** A photo that could be looked at, before any limits. */
export interface Candidate {
  kind: 'work' | 'harvest' | 'record';
  photoId: bigint;
  url: string;
  /** One photo per entry: several photos of one weighing say the same thing. */
  entry: string;
  photoDate: Date;
  groupKey: string;
  groupLabel: string;
  context: PhotoContext;
}

interface Farm {
  id: string;
  slug: string;
}

export interface RunSummary {
  enabled: boolean;
  answersSaved: number;
  photosSent: number;
  reports: number;
  spentThisMonthUsd: number;
}

/**
 * The weekly farm health report. Once a day (Vercel cron) it:
 *  1. reads the answers to photos sent the day before,
 *  2. writes last week's report (Monday, or once last week's answers are in),
 *  3. sends this week's new photos to Claude in one half-price batch.
 * Token use is kept small on purpose: photos at 1024 px, one per entry, at
 * most FARM_HEALTH_PER_GROUP per zone / crop a week and FARM_HEALTH_PER_WEEK
 * per farm, nothing for weeks without photos, and a hard monthly dollar cap
 * (FARM_HEALTH_MONTHLY_USD) that counts every photo before it is sent.
 */
@Injectable()
export class FarmHealthService {
  constructor(
    private readonly repo: FarmHealthRepository,
    private readonly claude: ClaudeClient,
    private readonly ai: AiSpend,
  ) {}

  async runDaily(now = Date.now(), cfg: FarmHealthConfig | null = farmHealthConfig()): Promise<RunSummary> {
    if (!cfg) return { enabled: false, answersSaved: 0, photosSent: 0, reports: 0, spentThisMonthUsd: 0 };
    const today = istDay(now);
    const answersSaved = await this.collect();
    const month = monthStartOf(today);
    const [farms, spent, overallLeft] = await Promise.all([this.repo.farmsBySlug(cfg.farms), this.repo.spentSince(month), this.ai.leftSince(month)]);
    // Its own cap, and never past the overall cap on all Claude features.
    const budget = { left: Math.min(cfg.monthlyUsd - spent, overallLeft) };
    const start = budget.left;
    let photosSent = 0;
    let reports = 0;
    for (const farm of farms) {
      try {
        if (await this.writeReport(farm, cfg, today, budget)) reports += 1;
        photosSent += await this.sendPhotos(farm, cfg, today, now, budget);
      } catch (e) {
        await reportError(e);
      }
    }
    const spentThisMonthUsd = Math.round((spent + start - budget.left) * 10_000) / 10_000;
    return { enabled: true, answersSaved, photosSent, reports, spentThisMonthUsd };
  }

  /**
   * The farm's report for a week (default: the latest), the weeks there are,
   * and `on`: whether reports are being written for this farm (so the app
   * doesn't promise a Monday report when the feature is off).
   */
  async view(ctx: FarmContext, week?: string, cfg: FarmHealthConfig | null = farmHealthConfig()) {
    const [row, weeks, onFarms] = await Promise.all([
      week ? this.repo.report(ctx.farmId, new Date(week)) : this.repo.latestReport(ctx.farmId),
      this.repo.reportWeeks(ctx.farmId, WEEKS_LISTED),
      cfg ? this.repo.farmsBySlug(cfg.farms) : Promise.resolve([] as { id: string }[]),
    ]);
    return {
      on: onFarms.some((f) => f.id === ctx.farmId),
      report: row ? { weekStart: isoDay(row.periodStart), photos: row.photos, createdAt: row.createdAt, ...(row.report as object) } : null,
      weeks: weeks.map((w) => isoDay(w.periodStart)),
    };
  }

  // ── 1. Answers ──

  /**
   * Saves the answers of every photo batch that has ended (weekly and farm
   * review photos alike). Returns how many were saved.
   */
  async collect(): Promise<number> {
    let saved = 0;
    for (const batchId of await this.repo.pendingBatches()) {
      try {
        const answers = await this.claude.batchAnswers(batchId);
        if (!answers) continue;
        for (const a of answers) {
          const [kind, id] = a.customId.split('-');
          const note = a.message ? toPhotoNote(answerJson(a.message)) : null;
          const cost = a.message ? costUsd(a.message.model, a.message.usage, true) : 0;
          await this.repo.finishNote(batchId, kind, BigInt(id), {
            status: note ? 'done' : 'failed',
            note: note ? (note as unknown as Prisma.InputJsonValue) : undefined,
            costUsd: cost,
          });
          if (note) saved += 1;
        }
        // Anything the batch didn't answer won't be: free its reservation.
        await this.repo.failBatch(batchId);
      } catch (e) {
        await reportError(e);
      }
    }
    return saved;
  }

  // ── 2. Last week's report ──

  private async writeReport(farm: Farm, cfg: FarmHealthConfig, today: Date, budget: { left: number }): Promise<boolean> {
    const thisWeek = weekStartOf(today);
    const lastWeek = addDays(thisWeek, -7);
    const [done, notes] = await Promise.all([this.repo.report(farm.id, lastWeek), this.repo.weekNotes(farm.id, lastWeek)]);
    // Already written, or no photos that week: no tokens.
    if (done || !notes.length) return false;
    // On Monday, wait for answers still coming; from Tuesday, write with what there is.
    if (notes.some((n) => n.status === 'pending') && today.getTime() === thisWeek.getTime()) return false;

    const seen = notes
      .filter((n) => n.status === 'done' && (n.note as unknown as PhotoNoteBody | null)?.useful)
      .map((n) => ({ ...n, body: { ...(n.context as unknown as PhotoContext), ...(n.note as unknown as PhotoNoteBody) } }));
    const groups = new Map<string, ReportGroupIn & { photos: { url: string; date: string; seen: string }[] }>();
    const before = await this.repo.report(farm.id, addDays(lastWeek, -7));
    const lastGroups = new Map(((before?.report as { groups?: { key: string; verdict: string; summary: string }[] })?.groups ?? []).map((g) => [g.key, g]));
    for (const n of seen) {
      let g = groups.get(n.groupKey);
      if (!g) {
        const b = lastGroups.get(n.groupKey);
        g = { key: n.groupKey, label: n.groupLabel, notes: [], before: b ? { verdict: b.verdict, summary: b.summary } : null, photos: [] };
        groups.set(n.groupKey, g);
      }
      g.notes.push(n.body);
      if (g.photos.length < PHOTOS_PER_GROUP) g.photos.push({ url: n.url, date: n.body.date, seen: n.body.summary });
    }
    const list = [...groups.values()];
    const mismatches = scaleMismatches(seen.map((n) => n.body));

    if (!list.length) {
      const report = { overall: 'No photo this week showed plants, soil or a harvest clearly enough to judge.', groups: [], mismatches };
      await this.repo.saveReport({ farmId: farm.id, weekStart: lastWeek, report, photos: notes.length, model: cfg.model, costUsd: 0 });
      return true;
    }
    if (budget.left < reportEstimateUsd(cfg.model)) return false;

    const msg = await this.claude.ask(reportRequest(cfg.model, isoDay(lastWeek), list));
    const cost = costUsd(msg.model, msg.usage, false);
    budget.left -= cost;
    const body = toReport(answerJson(msg), list);
    if (!body) throw new Error(`Farm health report for ${farm.slug} came back unreadable (${msg.stop_reason})`);
    const report = {
      overall: body.overall,
      groups: body.groups.map((g, i) => ({ ...g, photos: list[i].photos })),
      mismatches,
    };
    await this.repo.saveReport({ farmId: farm.id, weekStart: lastWeek, report, photos: notes.length, model: cfg.model, costUsd: cost });
    return true;
  }

  // ── 3. New photos ──

  private async sendPhotos(farm: Farm, cfg: FarmHealthConfig, today: Date, now: number, budget: { left: number }): Promise<number> {
    const links = photoLinkConfig();
    if (!links || !cfg.apiOrigin) return 0;
    const lastWeek = addDays(weekStartOf(today), -7);
    const [[work, harvests, records], notes] = await Promise.all([
      this.repo.candidates(farm.id, lastWeek, today),
      this.repo.notesSince(farm.id, lastWeek),
    ]);

    const done = new Set(notes.map((n) => `${n.kind}-${n.photoId}`));
    const perGroup = new Map<string, number>();
    const perWeek = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const n of notes) {
      bump(perGroup, `${isoDay(n.weekStart)}|${n.groupKey}`);
      bump(perWeek, isoDay(n.weekStart));
    }

    const all = [...work.map(fromWork), ...harvests.map(fromHarvest), ...records.map(fromRecord)]
      .filter((c) => !done.has(`${c.kind}-${c.photoId}`))
      // Newest first, so the cap keeps the latest look at each place.
      .sort((a, b) => b.photoDate.getTime() - a.photoDate.getTime() || Number(b.photoId - a.photoId));

    const est = photoEstimateUsd(cfg.model);
    const entries = new Set<string>();
    const picked: { c: Candidate; imageUrl: string; weekStart: Date }[] = [];
    for (const c of all) {
      if (budget.left < est) break;
      const imageUrl = signedImageUrl(c.url, links, cfg.apiOrigin, now);
      const weekStart = weekStartOf(c.photoDate);
      const wk = isoDay(weekStart);
      const gk = `${wk}|${c.groupKey}`;
      if (!imageUrl || entries.has(c.entry) || (perGroup.get(gk) ?? 0) >= cfg.perGroup || (perWeek.get(wk) ?? 0) >= cfg.perWeek) continue;
      entries.add(c.entry);
      bump(perGroup, gk);
      bump(perWeek, wk);
      budget.left -= est;
      picked.push({ c, imageUrl, weekStart });
    }
    if (!picked.length) return 0;

    const batchId = await this.claude.submitBatch(
      picked.map((p) => ({ customId: `${p.c.kind}-${p.c.photoId}`, params: photoRequest(cfg.model, p.imageUrl, p.c.context) })),
    );
    const rows: NewPhotoNote[] = picked.map(({ c, weekStart }) => ({
      farmId: farm.id,
      kind: c.kind,
      photoId: c.photoId,
      url: c.url,
      photoDate: c.photoDate,
      weekStart,
      groupKey: c.groupKey,
      groupLabel: c.groupLabel,
      context: c.context as unknown as Prisma.InputJsonValue,
      batchId,
      costUsd: est,
    }));
    await this.repo.addNotes(rows);
    return picked.length;
  }
}

/** Our signed link to a small copy (default 1024 px), or null for a photo not in our storage. */
export function signedImageUrl(url: string, links: PhotoLinkConfig, origin: string, now: number, width = CLAUDE_PHOTO_WIDTH): string | null {
  const signed = toSignedLinks(url, links, origin, now);
  return signed === url ? null : `${signed}&w=${width}`;
}

function clip(s: string | null | undefined, n = 200): string | null {
  const t = s?.trim();
  return t ? (t.length > n ? `${t.slice(0, n)}…` : t) : null;
}

export type Candidates = Awaited<ReturnType<FarmHealthRepository['candidates']>>;
type Named = { id: bigint; name: string } | null;

function byZone(zone: Named, fallback: { key: string; label: string }) {
  return zone ? { groupKey: `zone:${zone.id}`, groupLabel: zone.name } : { groupKey: fallback.key, groupLabel: fallback.label };
}

export function fromWork(p: Candidates[0][number]): Candidate {
  const a = p.activity;
  const zones = [...new Set(a.lines.map((l) => l.zone?.name).filter((z): z is string => !!z))];
  const types = [...new Set(a.lines.map((l) => l.activityType.name))];
  const zone = a.lines.find((l) => l.zone)?.zone ?? null;
  const place = clip(p.caption, 60);
  // A photo update has no lines: its field travels as the caption.
  const group = byZone(zone, place ? { key: `place:${place.toLowerCase()}`, label: place } : { key: 'farm', label: 'Whole farm' });
  return {
    kind: 'work',
    photoId: p.id,
    url: p.url,
    entry: `work-${a.id}`,
    photoDate: a.activityDate,
    ...group,
    context: {
      date: isoDay(a.activityDate),
      what: types.length ? `Work: ${types.join(', ')}` : 'Photo update',
      where: zones.join(', ') || place,
      note: clip(a.description),
      loggedKg: null,
    },
  };
}

export function fromHarvest(p: Candidates[1][number]): Candidate {
  const h = p.harvest;
  return {
    kind: 'harvest',
    photoId: p.id,
    url: p.url,
    entry: `harvest-${h.id}`,
    photoDate: h.harvestDate,
    groupKey: `crop:${h.crop.id}`,
    groupLabel: h.crop.name,
    context: { date: isoDay(h.harvestDate), what: `Harvest: ${h.crop.name}`, where: null, note: clip(h.notes), loggedKg: Number(h.weightKg) },
  };
}

export function fromRecord(p: Candidates[2][number]): Candidate {
  const pl = p.planting;
  const tc = p.treeCheck;
  const crop = (pl?.crop ?? tc?.tree.crop) as { id: bigint; name: string };
  const zone = pl ? pl.zone : (tc?.tree.zone ?? null);
  const date = (pl?.sowDate ?? tc?.checkDate) as Date;
  return {
    kind: 'record',
    photoId: p.id,
    url: p.url,
    entry: pl ? `planting-${pl.id}` : `check-${tc?.id}`,
    photoDate: date,
    ...byZone(zone, { key: `crop:${crop.id}`, label: crop.name }),
    context: {
      date: isoDay(date),
      what: pl ? `Planting: ${crop.name}` : `Tree check: ${tc?.tree.tag} ${crop.name}`,
      where: zone?.name ?? null,
      note: clip(pl ? pl.notes : tc?.notes),
      loggedKg: null,
    },
  };
}
