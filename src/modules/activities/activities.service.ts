import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { assertMayChange } from '../../common/auth/own-entry';
import type { FarmContext } from '../../common/auth/principal';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { updateOrConflict } from '../../common/http/if-match';
import { assertOwnReplay, replayed } from '../../common/http/replay';
import { ownFarmPhotos } from '../../common/utils/photos';
import {
  ActivitiesRepository,
  type ActivityFilter,
} from './activities.repository';
import { decodeCursor, pageOf } from '../../common/utils/query.dto';
import { EXPORT_PAGE, forEachPage } from '../../common/utils/report-sql';
import { enteredByLabel, round2, toActivityView } from './activity.view';
import { toCsv } from './csv';
import type {
  ActivityLineInput,
  ActivityQueryDto,
  UpdateActivityDto,
  CreateActivityDto,
  ExportQueryDto,
  LabourReportQueryDto,
} from './dto/activity.dto';

const DEFAULT_LIST_LIMIT = 50;

/** Rules for the work log: recording entries, listing, labour analysis. */
@Injectable()
export class ActivitiesService {
  constructor(private readonly repo: ActivitiesRepository) {}

  /**
   * Record a work-log entry. Workers are recorded as the worker; members
   * as the person who entered it. Safe to retry: an entry with a clientId
   * that's already saved is returned instead of being saved twice.
   */
  async create(ctx: FarmContext, dto: CreateActivityDto) {
    const description = dto.description?.trim() || undefined;
    const lines = dto.lines ?? [];
    // A photo update (photos only) is fine too.
    if (!description && lines.length === 0 && !dto.photos?.length) {
      throw new BadRequestException('Add a description, a photo or at least one line of work');
    }

    // The retry lookup and the zone/type checks run together: one database
    // round trip instead of three. An entry already saved wins, as before.
    const p = ctx.principal;
    // A member may say which worker did it; a worker's entry is always their own.
    const forWorker = p.kind === 'worker' ? p.workerId : dto.workerId;
    const [existing, problem] = await Promise.all([
      dto.clientId ? this.repo.findByClientId(ctx.farmId, dto.clientId) : null,
      this.findReferenceProblem(ctx.farmId, lines, p.kind === 'member' ? dto.workerId : undefined),
    ]);
    if (existing) {
      assertOwnReplay(ctx.principal, existing);
      return replayed(toActivityView(existing));
    }
    if (problem) throw new BadRequestException(problem);
    const otherWorker = p.kind === 'member' ? dto.otherWorker?.trim() || undefined : undefined;
    if (otherWorker && dto.workerId) throw new BadRequestException('Pick a worker or Other, not both');

    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        activityDate: new Date(dto.activityDate),
        description,
        clientId: dto.clientId,
        workerId: forWorker,
        otherWorker,
        createdBy: p.kind === 'member' ? p.userId : undefined,
        latitude: dto.latitude,
        longitude: dto.longitude,
        lines: lines.map((l) => ({
          activityTypeId: BigInt(l.activityTypeId),
          zoneId: l.zoneId ? BigInt(l.zoneId) : undefined,
          workerCount: l.workerCount ?? 1,
          hoursEach: l.hoursEach,
          notes: l.notes?.trim() || undefined,
        })),
        photos: ownFarmPhotos(ctx.farmId, dto.photos),
      });
      return toActivityView(created);
    } catch (e) {
      // Two copies of the same offline entry arrived at once: keep the first.
      if (dto.clientId && isUniqueViolation(e)) {
        const existing = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (existing) {
          assertOwnReplay(ctx.principal, existing);
          return replayed(toActivityView(existing));
        }
      }
      throw e;
    }
  }

  /**
   * Fix a work entry: its date, description or lines (all lines replaced).
   * Members with Field write fix any; a worker their own, for 24 hours after
   * saving. New lines' fields and work types must be this farm's, and the
   * entry must keep a description, a line or a photo.
   */
  async update(ctx: FarmContext, id: string, dto: UpdateActivityDto, expected?: number) {
    const [entry, problem] = await Promise.all([
      this.repo.findById(ctx.farmId, BigInt(id)),
      dto.lines ? this.findReferenceProblem(ctx.farmId, dto.lines) : null,
    ]);
    if (!entry) throw new NotFoundException('Work entry not found');
    assertMayChange(ctx.principal, entry);
    if (problem) throw new BadRequestException(problem);
    const description = dto.description === undefined ? undefined : dto.description?.trim() || null;
    // Only a change that removes something can leave the entry empty.
    if (description === null || dto.lines?.length === 0) {
      const now = await this.repo.contents(entry.id);
      const hasDescription = description === undefined ? Boolean(now?.description) : Boolean(description);
      const lineCount = dto.lines ? dto.lines.length : (now?._count.lines ?? 0);
      if (!hasDescription && lineCount === 0 && !now?._count.photos) {
        throw new BadRequestException('Add a description, a photo or at least one line of work');
      }
    }
    const updated = await updateOrConflict(expected, () => this.repo.update(entry.id, {
      activityDate: dto.activityDate ? new Date(dto.activityDate) : undefined,
      description,
      lines: dto.lines?.map((l) => ({
        activityTypeId: BigInt(l.activityTypeId),
        zoneId: l.zoneId ? BigInt(l.zoneId) : undefined,
        workerCount: l.workerCount ?? 1,
        hoursEach: l.hoursEach,
        notes: l.notes?.trim() || undefined,
      })),
    }, expected));
    return toActivityView(updated);
  }

  /** Recent entries, newest first. Workers only ever see their own. */
  /** Delete a wrong entry: members with Field write any; workers their own, for 24 hours. */
  async remove(ctx: FarmContext, id: string) {
    const activity = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!activity) throw new NotFoundException('Work entry not found');
    assertMayChange(ctx.principal, activity);
    await this.repo.delete(ctx.farmId, activity.id);
  }

  async list(ctx: FarmContext, q: ActivityQueryDto) {
    const limit = q.limit ?? DEFAULT_LIST_LIMIT;
    const after = q.paged && q.cursor ? decodeCursor(q.cursor) : undefined;
    const rows = await this.repo.list(this.filter(ctx, q), q.paged ? limit + 1 : limit, after);
    return pageOf(rows, limit, q.paged, toActivityView, (a) => ({ date: a.activityDate, id: a.id }));
  }

  /**
   * Labour-hours (people × hours) grouped by zone, crop, activity type,
   * worker or month — the owner's main analysis.
   */
  async labourReport(ctx: FarmContext, q: LabourReportQueryDto) {
    const filter = this.filter(ctx, q);
    const [rows, entryCount] = await Promise.all([this.repo.labourGroups(filter, q.groupBy), this.repo.count(filter)]);
    let total = 0;
    let lineCount = 0;
    const groups = rows.map((r) => {
      const g = {
        key: r.key,
        label: r.label,
        labourHours: Number(r.labourHours),
        lineCount: Number(r.lineCount),
        entryCount: Number(r.entryCount),
      };
      total += g.labourHours;
      lineCount += g.lineCount;
      return g;
    });
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { labourHours: round2(total), lineCount, entryCount },
      groups: groups
        .map((g) => ({ ...g, labourHours: round2(g.labourHours) }))
        .sort((x, y) => y.labourHours - x.labourHours || x.label.localeCompare(y.label)),
    };
  }

  /** One spreadsheet row per line of work (entries without lines get one row). */
  async exportCsv(ctx: FarmContext, q: ExportQueryDto): Promise<string> {
    const filter = this.filter(ctx, q);
    const header = [
      'Date', 'Entered by', 'Activity', 'Zone', 'Crop', 'Workers', 'Hours each',
      'Labour hours', 'Line notes', 'Description', 'Photos', 'Latitude', 'Longitude',
    ];
    const out: (string | number | null)[][] = [header];
    // Every matching entry (no cap), a page at a time.
    await forEachPage((after) => this.repo.exportPage(filter, EXPORT_PAGE, after), (a) => {
      const date = a.activityDate.toISOString().slice(0, 10);
      const common = {
        by: enteredByLabel(a),
        description: a.description,
        photos: a.photos.length,
        lat: a.latitude === null ? null : Number(a.latitude),
        lng: a.longitude === null ? null : Number(a.longitude),
      };
      if (a.lines.length === 0) {
        out.push([date, common.by, null, null, null, null, null, null, null,
          common.description, common.photos, common.lat, common.lng]);
      }
      for (const l of a.lines) {
        const hoursEach = Number(l.hoursEach);
        out.push([
          date, common.by, l.activityType.name, l.zone?.name ?? null, l.zone?.crop?.name ?? null,
          l.workerCount, hoursEach, round2(l.workerCount * hoursEach), l.notes,
          common.description, common.photos, common.lat, common.lng,
        ]);
      }
    });
    return toCsv(out);
  }

  private filter(
    ctx: FarmContext,
    q: { from?: string; to?: string; zoneId?: string; activityTypeId?: string; workerId?: string },
  ): ActivityFilter {
    return {
      farmId: ctx.farmId,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
      zoneId: q.zoneId ? BigInt(q.zoneId) : undefined,
      activityTypeId: q.activityTypeId ? BigInt(q.activityTypeId) : undefined,
      // A worker's token decides whose entries they see — never the query.
      workerId: ctx.principal.kind === 'worker' ? ctx.principal.workerId : q.workerId,
    };
  }

  /** Every activity type / zone on the lines must belong to this farm. Returns what's wrong, if anything. */
  private async findReferenceProblem(farmId: string, lines: ActivityLineInput[], workerId?: string): Promise<string | null> {
    const typeIds = unique(lines.map((l) => l.activityTypeId));
    const zoneIds = unique(lines.flatMap((l) => (l.zoneId ? [l.zoneId] : [])));
    const [types, zones, workerOk] = await Promise.all([
      typeIds.length ? this.repo.existingActivityTypeIds(farmId, typeIds.map((id) => BigInt(id))) : [],
      zoneIds.length ? this.repo.existingZoneIds(farmId, zoneIds.map((id) => BigInt(id))) : [],
      workerId ? this.repo.workerInFarm(farmId, workerId) : true,
    ]);
    if (types.length !== typeIds.length) return 'Unknown activity type';
    if (zones.length !== zoneIds.length) return 'Unknown zone';
    if (!workerOk) return 'Unknown worker';
    return null;
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

