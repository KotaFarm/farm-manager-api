import { Injectable, NotFoundException } from '@nestjs/common';
import { round2 } from '../harvests/harvest.view';
import type {
  PublicHarvestListQueryDto,
  PublicHarvestSummaryQueryDto,
} from './dto/public.dto';
import { PublicRepository, type PublicHarvestRow, type PublicRange } from './public.repository';

const DEFAULT_PAGE = 50;
/** Totals read at most this many harvests (years for one farm). */
const MAX_SUMMARY_ROWS = 20000;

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
    const rows = await this.repo.listHarvests(
      this.range(farm.id, q),
      limit + 1,
      q.cursor ? BigInt(q.cursor) : undefined,
    );
    const page = rows.slice(0, limit);
    return {
      data: page.map(toPublicHarvest),
      nextCursor: rows.length > limit ? String(page[page.length - 1].id) : null,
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
      this.repo.harvestAmounts(this.range(farm.id, q), MAX_SUMMARY_ROWS),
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
    for (const h of rows) {
      const kg = Number(h.weightKg);
      logged += kg;
      if (groupBy === 'crop') add(String(h.crop.id), h.crop.name, kg, 1);
      else add(day(h.harvestDate).slice(0, 7), day(h.harvestDate).slice(0, 7), kg, 1);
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
      totals: { weightKg: round2(logged + baselineKg), count: rows.length, baselineKg: round2(baselineKg) },
      groups: list,
    };
  }

  /** The farm's crops in use. */
  async crops(slug: string) {
    const farm = await this.findFarm(slug);
    return { data: await this.repo.listCrops(farm.id) };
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
