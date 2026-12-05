import { Injectable, NotFoundException } from '@nestjs/common';
import { round2 } from '../harvests/harvest.view';
import type {
  PublicHarvestListQueryDto,
  PublicHarvestSummaryQueryDto,
} from './dto/public.dto';
import { PublicRepository, type PublicHarvestRow, type PublicRange, type PublicTreeRow } from './public.repository';
import { SALE_GRACE_DAYS, farmToday, shelfLifeDays, stockStatus } from './availability';
import { decodeCursor, encodeCursor } from '../../common/utils/query.dto';

const DEFAULT_PAGE = 50;

/** Slugs of farms that chose to share data publicly (comma-separated env, default Kovana's). */
export function publicFarms(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.PUBLIC_FARMS ?? env.PUBLIC_HARVEST_FARMS ?? 'kovana')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function day(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Public shape of a harvest. */
export function toPublicHarvest(h: PublicHarvestRow) {
  return {
    id: h.id,
    date: day(h.harvestDate),
    crop: h.crop,
    weightKg: Number(h.weightKg),
    grade: h.quality,
    photos: h.photos,
  };
}

/** Public shape of a tree: no notes, no who-checked-it. */
export function toPublicTree(t: PublicTreeRow) {
  return {
    id: t.id,
    tag: t.tag,
    crop: t.crop,
    zone: t.zone?.name ?? null,
    health: t.health,
    taggedDate: t.taggedDate ? day(t.taggedDate) : null,
    checks: t.checks.map((c) => ({
      id: c.id,
      date: day(c.checkDate),
      photos: c.photos.map((p) => ({ url: p.url, caption: p.caption, takenAt: p.takenAt ? p.takenAt.toISOString() : null })),
    })),
  };
}

/**
 * The public, read-only API for websites and partners (e.g. kotaearth.com).
 * No sign-in. Only farms listed in PUBLIC_FARMS answer; any other slug is
 * "not found", the same as one that doesn't exist. Answers carry display
 * fields only: never notes, people, customers, prices or internal settings.
 */
@Injectable()
export class PublicService {
  constructor(private readonly repo: PublicRepository) {}

  /** Name and since when harvests are logged. */
  async farm(slug: string) {
    const farm = await this.findFarm(slug);
    const first = await this.repo.firstHarvest(farm.id);
    return {
      slug: farm.slug,
      name: farm.name,
      timezone: farm.timezone,
      trackingSince: first ? day(first.harvestDate) : null,
    };
  }

  /** One page of harvests, newest first. Pass `nextCursor` back for the next page. */
  async harvests(slug: string, q: PublicHarvestListQueryDto) {
    const farm = await this.findFarm(slug);
    const limit = q.limit ?? DEFAULT_PAGE;
    // One extra row tells whether another page exists.
    // A bare id is the old cursor, still accepted; new ones are opaque.
    const after = !q.cursor ? undefined : /^\d+$/.test(q.cursor) ? BigInt(q.cursor) : decodeCursor(q.cursor);
    const rows = await this.repo.listHarvests(this.range(farm.id, q), limit + 1, after);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      data: page.map(toPublicHarvest),
      nextCursor: rows.length > limit ? encodeCursor(last.harvestDate, last.id) : null,
    };
  }

  /**
   * Kilograms by crop or month. An all-time summary (no `from`) also counts
   * each crop's pre-tracking baseline (kilograms harvested before entries
   * were logged one by one): in the total and, by crop, in that crop's group.
   * `count` is logged harvests only.
   */
  async harvestSummary(slug: string, q: PublicHarvestSummaryQueryDto) {
    const farm = await this.findFarm(slug);
    const groupBy = q.groupBy ?? 'crop';
    const [rows, baselines] = await Promise.all([
      this.repo.harvestGroups(this.range(farm.id, q), groupBy),
      q.from ? [] : this.repo.cropBaselines(farm.id),
    ]);
    const groups = new Map<string, { key: string; label: string; weightKg: number; count: number }>();
    const add = (key: string, label: string, kg: number, count: number) => {
      const g = groups.get(key) ?? { key, label, weightKg: 0, count: 0 };
      g.weightKg += kg;
      g.count += count;
      groups.set(key, g);
    };
    let logged = 0;
    let count = 0;
    for (const r of rows) {
      const kg = Number(r.weightKg);
      logged += kg;
      count += Number(r.count);
      add(r.key, r.label, kg, Number(r.count));
    }
    let baselineKg = 0;
    for (const c of baselines) {
      const kg = Number(c.baselineKg);
      baselineKg += kg;
      if (groupBy === 'crop') add(String(c.id), c.name, kg, 0);
    }
    const list = [...groups.values()].map((g) => ({ ...g, weightKg: round2(g.weightKg) }));
    list.sort(groupBy === 'crop'
      ? (x, y) => y.weightKg - x.weightKg || x.label.localeCompare(y.label)
      : (x, y) => x.key.localeCompare(y.key));
    return {
      groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { weightKg: round2(logged + baselineKg), count, baselineKg: round2(baselineKg) },
      groups: list,
    };
  }

  /** The farm's crops in use. */
  async crops(slug: string) {
    const farm = await this.findFarm(slug);
    return { data: await this.repo.listCrops(farm.id) };
  }

  /**
   * What's for sale today: per crop only a status (AVAILABLE, LOW,
   * UNAVAILABLE), never kilograms or sales. See `availability.ts`.
   */
  async availability(slug: string, now: Date = new Date()) {
    const farm = await this.findFarm(slug);
    const today = farmToday(farm.timezone, now);
    const crops = await this.repo.saleableCrops(farm.id);
    const windows = crops.map((c) => ({ id: c.id, days: shelfLifeDays(c) }));
    const rows = await this.repo.stockWindows(windows, today, SALE_GRACE_DAYS);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return {
      asOf: today,
      data: crops.map((c, i) => {
        const r = byId.get(c.id.toString());
        return {
          crop: { id: c.id, name: c.name, category: c.category },
          localName: c.localName,
          description: c.description,
          status: stockStatus(r?.harvestedKg ?? 0, r?.soldKg ?? 0, c.stockOverride),
          manual: c.stockOverride !== null,
          shelfLifeDays: windows[i].days,
          lastHarvestDate: r?.lastHarvest ? day(r.lastHarvest) : null,
          photo: r?.photoUrl ? { url: r.photoUrl, caption: null } : null,
        };
      }),
    };
  }

  /** Every tagged tree with its checks (newest first) and their photos. */
  async trees(slug: string) {
    const farm = await this.findFarm(slug);
    return { data: (await this.repo.listTrees(farm.id)).map(toPublicTree) };
  }

  private async findFarm(slug: string) {
    const farm = publicFarms().includes(slug) ? await this.repo.findFarm(slug) : null;
    if (!farm) throw new NotFoundException('Farm not found');
    return farm;
  }

  private range(farmId: string, q: { from?: string; to?: string }): PublicRange {
    return { farmId, from: q.from ? new Date(q.from) : undefined, to: q.to ? new Date(q.to) : undefined };
  }
}
