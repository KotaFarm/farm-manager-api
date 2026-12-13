import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { assertMayChange } from '../../common/auth/own-entry';
import { editor } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { updateOrConflict } from '../../common/http/if-match';
import { assertOwnReplay, replayed } from '../../common/http/replay';
import { ownFarmPhotos } from '../../common/utils/photos';
import { toCsv } from '../activities/csv';
import { CropsService } from '../crops/crops.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  HarvestsRepository,
  type HarvestFilter,
} from './harvests.repository';
import { decodeCursor, pageOf } from '../../common/utils/query.dto';
import { EXPORT_PAGE, forEachPage } from '../../common/utils/report-sql';
import { enteredByLabel, round2, toFarmHarvestView, toHarvestView } from './harvest.view';
import { farmDay } from '../tasks/tasks.service';
import { toHarvestMonths } from './harvest-months.logic';
import type {
  CreateHarvestDto,
  HarvestExportQueryDto,
  HarvestQueryDto,
  HarvestReportQueryDto,
  UpdateHarvestDto,
} from './dto/harvest.dto';

const DEFAULT_LIST_LIMIT = 50;
/** Farm days `GET /harvests/farm` shows by default: today and yesterday. */
export const FARM_HARVEST_DAYS = 2;
/** At most this many rows (a week of a busy farm is well under it). */
export const FARM_HARVEST_LIMIT = 200;

/** Rules for harvests: recording, listing, fixing mistakes, totals. */
@Injectable()
export class HarvestsService {
  constructor(
    private readonly repo: HarvestsRepository,
    private readonly crops: CropsService,
    private readonly notifications: NotificationsService,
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
    if (existing) {
      assertOwnReplay(ctx.principal, existing);
      return replayed(toHarvestView(existing));
    }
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
      const view = toHarvestView(created);
      // Only a new harvest: a retry of one already saved returned above.
      this.notifications.newHarvest(ctx, view);
      return view;
    } catch (e) {
      // Two copies of the same offline harvest arrived at once: keep the first.
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (again) {
          assertOwnReplay(ctx.principal, again);
          return replayed(toHarvestView(again));
        }
      }
      throw e;
    }
  }

  /** Recent harvests, newest first. Workers only ever see their own. */
  async list(ctx: FarmContext, q: HarvestQueryDto) {
    const limit = q.limit ?? DEFAULT_LIST_LIMIT;
    const after = q.paged && q.cursor ? decodeCursor(q.cursor) : undefined;
    const rows = await this.repo.list(this.filter(ctx, q), q.paged ? limit + 1 : limit, after);
    return pageOf(rows, limit, q.paged, toHarvestView, (h) => ({ date: h.harvestDate, id: h.id }));
  }

  /**
   * Everyone's harvests of the last `days` farm days (today included),
   * newest first, for anyone who may see harvests, workers too (Gagan,
   * Dec 2026: two workers entered the same picking; seeing the farm's
   * harvests lets them check first). Read only: fixing and deleting still
   * go through `assertMayChange`, so a worker changes only their own.
   */
  async farmRecent(ctx: FarmContext, days = FARM_HARVEST_DAYS, now = new Date()) {
    const from = new Date(`${farmDay(now)}T00:00:00.000Z`);
    from.setUTCDate(from.getUTCDate() - (days - 1));
    const rows = await this.repo.list({ farmId: ctx.farmId, from }, FARM_HARVEST_LIMIT);
    return rows.map((h) => toFarmHarvestView(h, ctx.principal));
  }

  /**
   * Members with Field write fix a wrong entry or add photos to it; workers
   * their own, for 24 hours.
   */
  async update(ctx: FarmContext, id: string, dto: UpdateHarvestDto, expected?: number) {
    const [harvest, crop] = await Promise.all([
      this.repo.findById(ctx.farmId, BigInt(id)),
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
    ]);
    if (!harvest) throw new NotFoundException('Harvest not found');
    assertMayChange(ctx.principal, harvest);
    if (crop === null) throw new BadRequestException('Unknown crop');
    // A resent fix (offline retry) carries the same uploaded photos: add each once.
    const had = new Set(harvest.photos.map((p) => p.url));
    const photos = ownFarmPhotos(ctx.farmId, dto.photos).filter((p) => !had.has(p.url));
    const { photos: _photos, ...fields } = dto;
    // Only adding a photo isn't a fix of the record: `updatedBy` stays, so the AppSheet sync keeps it current.
    const edited = Object.values(fields).some((v) => v !== undefined);
    const updated = await updateOrConflict(expected, () => this.repo.update(harvest.id, {
      harvestDate: dto.harvestDate ? new Date(dto.harvestDate) : undefined,
      cropId: crop?.id,
      weightKg: dto.weightKg,
      quality: dto.quality,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      updatedBy: edited ? editor(ctx.principal) : undefined,
      photos,
    }, expected, harvest.photos.length));
    return toHarvestView(updated);
  }

  /** Members with Field write delete a wrong entry; workers their own, for 24 hours. */
  async remove(ctx: FarmContext, id: string) {
    const harvest = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!harvest) throw new NotFoundException('Harvest not found');
    assertMayChange(ctx.principal, harvest);
    await this.repo.delete(ctx.farmId, harvest.id);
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
      this.repo.reportGroups(this.filter(ctx, q), q.groupBy),
      withBaseline ? this.repo.cropBaselines(ctx.farmId) : [],
    ]);
    const groups = new Map<string, { key: string; label: string; weightKg: number; count: number }>();
    let total = 0;
    let count = 0;
    for (const r of rows) {
      const g = { key: r.key, label: r.label, weightKg: Number(r.weightKg), count: Number(r.count) };
      groups.set(g.key, g);
      total += g.weightKg;
      count += g.count;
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
      totals: { weightKg: round2(total + baselineKg), count, baselineKg: round2(baselineKg) },
      groups: [...groups.values()]
        .map((g) => ({ ...g, weightKg: round2(g.weightKg) }))
        .sort((x, y) => y.weightKg - x.weightKg || x.label.localeCompare(y.label)),
    };
  }

  /**
   * Each crop's kilograms per calendar month, all time, with its best months
   * (`toHarvestMonths`): which months are most productive for a crop. Logged
   * harvests only: the pre-tracking baseline has no dates. A worker gets
   * their own harvests, like the other reports.
   */
  async months(ctx: FarmContext) {
    return toHarvestMonths(await this.repo.monthGroups(this.filter(ctx, {})));
  }

  /** Spreadsheet download: one row per harvest. */
  async exportCsv(ctx: FarmContext, q: HarvestExportQueryDto): Promise<string> {
    const out: (string | number | null)[][] = [
      ['Date', 'Crop', 'Weight (kg)', 'Grade', 'Entered by', 'Notes', 'Photos'],
    ];
    const filter = this.filter(ctx, q);
    // Every matching harvest (no cap), a page at a time.
    await forEachPage((after) => this.repo.exportPage(filter, EXPORT_PAGE, after), (h) => {
      out.push([
        h.harvestDate.toISOString().slice(0, 10),
        h.crop.name,
        Number(h.weightKg),
        h.quality,
        enteredByLabel(h),
        h.notes,
        h.photos.map((p) => p.url).join(' '),
      ]);
    });
    return toCsv(out);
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

