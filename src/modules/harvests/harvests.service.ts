import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { assertMayChange } from '../../common/auth/own-entry';
import { editor } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { ownFarmPhotos } from '../../common/utils/photos';
import { toCsv } from '../activities/csv';
import { CropsService } from '../crops/crops.service';
import { FarmsService } from '../farms/farms.service';
import {
  HarvestsRepository,
  type HarvestFilter,
  type HarvestRecord,
} from './harvests.repository';
import { enteredByLabel, round2, toHarvestView } from './harvest.view';
import type {
  CreateHarvestDto,
  HarvestExportQueryDto,
  HarvestGroup,
  HarvestQueryDto,
  HarvestReportQueryDto,
  UpdateHarvestDto,
} from './dto/harvest.dto';

const DEFAULT_LIST_LIMIT = 50;
/** Reports and exports read at most this many harvests (years for one farm). */
const MAX_ANALYSIS_ROWS = 20000;

/** Rules for harvests: recording, listing, fixing mistakes, totals. */
@Injectable()
export class HarvestsService {
  constructor(
    private readonly repo: HarvestsRepository,
    private readonly crops: CropsService,
    private readonly farms: FarmsService,
  ) {}

  /**
   * Record a harvest. Workers pick a crop from the list; members may also
   * type a crop name. Safe to retry: a harvest with a clientId that's
   * already saved is returned instead of being saved twice.
   */
  async create(ctx: FarmContext, dto: CreateHarvestDto) {
    const p = ctx.principal;
    if (!dto.cropId && !(dto.crop && p.kind === 'member')) {
      throw new BadRequestException('Pick a crop');
    }

    // The retry lookup and the crop check run together: one round trip.
    const [existing, cropId] = await Promise.all([
      dto.clientId ? this.repo.findByClientId(ctx.farmId, dto.clientId) : null,
      this.cropIdFor(ctx.farmId, dto),
    ]);
    if (existing) return toHarvestView(existing);
    if (cropId === null) throw new BadRequestException('Unknown crop');

    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        cropId,
        harvestDate: new Date(dto.harvestDate),
        weightKg: dto.weightKg,
        quality: dto.quality,
        notes: dto.notes?.trim() || undefined,
        clientId: dto.clientId,
        workerId: p.kind === 'worker' ? p.workerId : undefined,
        createdBy: p.kind === 'member' ? p.userId : undefined,
        photos: ownFarmPhotos(ctx.farmId, dto.photos),
      });
      return toHarvestView(created);
    } catch (e) {
      // Two copies of the same offline harvest arrived at once: keep the first.
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (again) return toHarvestView(again);
      }
      throw e;
    }
  }

  /** Recent harvests, newest first. Workers only ever see their own. */
  async list(ctx: FarmContext, q: HarvestQueryDto) {
    const rows = await this.repo.list(this.filter(ctx, q), q.limit ?? DEFAULT_LIST_LIMIT);
    return rows.map(toHarvestView);
  }

  /** Members with Field write fix a wrong entry; workers their own, for 24 hours. */
  async update(ctx: FarmContext, id: string, dto: UpdateHarvestDto) {
    const [harvest, crop] = await Promise.all([
      this.repo.findById(ctx.farmId, BigInt(id)),
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
    ]);
    if (!harvest) throw new NotFoundException('Harvest not found');
    assertMayChange(ctx.principal, harvest);
    if (crop === null) throw new BadRequestException('Unknown crop');
    const updated = await this.repo.update(harvest.id, {
      harvestDate: dto.harvestDate ? new Date(dto.harvestDate) : undefined,
      cropId: crop?.id,
      weightKg: dto.weightKg,
      quality: dto.quality,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      updatedBy: editor(ctx.principal),
    });
    return toHarvestView(updated);
  }

  /** Members with Field write delete a wrong entry; workers their own, for 24 hours. */
  async remove(ctx: FarmContext, id: string) {
    const harvest = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!harvest) throw new NotFoundException('Harvest not found');
    assertMayChange(ctx.principal, harvest);
    await this.repo.delete(harvest.id);
    return { deleted: true };
  }

  /**
   * Kilograms by crop, month, grade or worker. An all-time report (no
   * `from`) for a member also counts each crop's pre-tracking baseline
   * (`crops.baseline_kg`, kilograms harvested before entries were logged one
   * by one): in the total and, grouped by crop, in that crop's group, the
   * same as the website's Harvest Meter. Never in counts, other groupings or
   * dated periods, and never for workers (they see only their own entries).
   */
  async report(ctx: FarmContext, q: HarvestReportQueryDto) {
    const withBaseline = !q.from && ctx.principal.kind === 'member';
    const [rows, baselines] = await Promise.all([
      this.repo.list(this.filter(ctx, q), MAX_ANALYSIS_ROWS, 'asc'),
      withBaseline ? this.repo.cropBaselines(ctx.farmId) : [],
    ]);
    const groups = new Map<string, { key: string; label: string; weightKg: number; count: number }>();
    let total = 0;
    for (const h of rows) {
      const { key, label } = groupKey(q.groupBy, h);
      const kg = Number(h.weightKg);
      let g = groups.get(key);
      if (!g) {
        g = { key, label, weightKg: 0, count: 0 };
        groups.set(key, g);
      }
      g.weightKg += kg;
      g.count += 1;
      total += kg;
    }
    let baselineKg = 0;
    for (const c of baselines) {
      const kg = Number(c.baselineKg);
      baselineKg += kg;
      if (q.groupBy !== 'crop') continue;
      const key = `crop:${c.id}`;
      const g = groups.get(key) ?? { key, label: c.name, weightKg: 0, count: 0 };
      g.weightKg += kg;
      groups.set(key, g);
    }
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      // weightKg includes baselineKg; count is logged entries only.
      totals: { weightKg: round2(total + baselineKg), count: rows.length, baselineKg: round2(baselineKg) },
      groups: [...groups.values()]
        .map((g) => ({ ...g, weightKg: round2(g.weightKg) }))
        .sort((x, y) => y.weightKg - x.weightKg || x.label.localeCompare(y.label)),
    };
  }

  /** Spreadsheet download: one row per harvest. */
  async exportCsv(ctx: FarmContext, q: HarvestExportQueryDto): Promise<string> {
    const rows = await this.repo.list(this.filter(ctx, q), MAX_ANALYSIS_ROWS, 'asc');
    const out: (string | number | null)[][] = [
      ['Date', 'Crop', 'Weight (kg)', 'Grade', 'Entered by', 'Notes', 'Photos'],
    ];
    for (const h of rows) {
      out.push([
        h.harvestDate.toISOString().slice(0, 10),
        h.crop.name,
        Number(h.weightKg),
        h.quality,
        enteredByLabel(h),
        h.notes,
        h.photos.map((p) => p.url).join(' '),
      ]);
    }
    return toCsv(out);
  }

  /**
   * Public read for the Harvest Meter — by farm slug, no auth. Only farms
   * that chose a public feed (PUBLIC_HARVEST_FARMS, default "kovana"); any
   * other farm answers "not found", the same as a slug that doesn't exist.
   */
  async publicListBySlug(slug: string, limit?: number) {
    if (!publicHarvestFarms().includes(slug)) throw new NotFoundException('Farm not found');
    const farm = await this.farms.findBySlug(slug);
    if (!farm) throw new NotFoundException('Farm not found');
    return this.repo.publicListForFarm(farm.id, limit);
  }

  /** The crop's id, or null if a picked crop isn't this farm's. */
  private async cropIdFor(farmId: string, dto: CreateHarvestDto): Promise<bigint | null> {
    if (dto.cropId) return (await this.repo.findCrop(farmId, BigInt(dto.cropId)))?.id ?? null;
    return (await this.crops.resolveOrCreate(farmId, dto.crop as string)).id;
  }

  private filter(ctx: FarmContext, q: { from?: string; to?: string; cropId?: string }): HarvestFilter {
    return {
      farmId: ctx.farmId,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
      cropId: q.cropId ? BigInt(q.cropId) : undefined,
      // A worker's token decides whose harvests they see — never the query.
      workerId: ctx.principal.kind === 'worker' ? ctx.principal.workerId : undefined,
    };
  }
}

/** Slugs of farms whose harvests are public (comma-separated env, default Kovana's). */
export function publicHarvestFarms(): string[] {
  return (process.env.PUBLIC_HARVEST_FARMS ?? 'kovana')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const GRADE_LABELS: Record<string, string> = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };

function groupKey(groupBy: HarvestGroup, h: HarvestRecord): { key: string; label: string } {
  switch (groupBy) {
    case 'crop':
      return { key: `crop:${h.crop.id}`, label: h.crop.name };
    case 'month': {
      const month = h.harvestDate.toISOString().slice(0, 7);
      return { key: `month:${month}`, label: month };
    }
    case 'grade':
      return h.quality
        ? { key: `grade:${h.quality}`, label: GRADE_LABELS[h.quality] }
        : { key: 'grade:none', label: 'Not graded' };
    case 'worker':
      return { key: `by:${h.worker?.id ?? h.enteredBy?.id ?? 'unknown'}`, label: enteredByLabel(h) };
  }
}
