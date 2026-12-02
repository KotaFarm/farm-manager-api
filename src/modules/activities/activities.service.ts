import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { assertMayChange } from '../../common/auth/own-entry';
import type { FarmContext } from '../../common/auth/principal';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { ownFarmPhotos } from '../../common/utils/photos';
import {
  ActivitiesRepository,
  type ActivityFilter,
  type ActivityRecord,
} from './activities.repository';
import { enteredByLabel, round2, toActivityView } from './activity.view';
import { toCsv } from './csv';
import type {
  ActivityLineInput,
  ActivityQueryDto,
  CreateActivityDto,
  ExportQueryDto,
  LabourReportQueryDto,
  ReportGroup,
} from './dto/activity.dto';

const DEFAULT_LIST_LIMIT = 50;
/** Reports and exports read at most this many entries (years for one farm). */
const MAX_ANALYSIS_ROWS = 20000;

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
    if (existing) return toActivityView(existing);
    if (problem) throw new BadRequestException(problem);

    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        activityDate: new Date(dto.activityDate),
        description,
        clientId: dto.clientId,
        workerId: forWorker,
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
        if (existing) return toActivityView(existing);
      }
      throw e;
    }
  }

  /** Recent entries, newest first. Workers only ever see their own. */
  /** Delete a wrong entry: members with Field write any; workers their own, for 24 hours. */
  async remove(ctx: FarmContext, id: string) {
    const activity = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!activity) throw new NotFoundException('Work entry not found');
    assertMayChange(ctx.principal, activity);
    await this.repo.delete(activity.id);
    return { deleted: true };
  }

  async list(ctx: FarmContext, q: ActivityQueryDto) {
    const rows = await this.repo.list(this.filter(ctx, q), q.limit ?? DEFAULT_LIST_LIMIT);
    return rows.map(toActivityView);
  }

  /**
   * Labour-hours (people × hours) grouped by zone, crop, activity type,
   * worker or month — the owner's main analysis.
   */
  async labourReport(ctx: FarmContext, q: LabourReportQueryDto) {
    const rows = await this.repo.list(this.filter(ctx, q), MAX_ANALYSIS_ROWS, 'asc');
    const groups = new Map<
      string,
      { key: string; label: string; labourHours: number; lineCount: number; entries: Set<string> }
    >();
    let total = 0;
    let lineCount = 0;
    for (const a of rows) {
      for (const line of a.lines) {
        const { key, label } = groupKey(q.groupBy, a, line);
        const hours = line.workerCount * Number(line.hoursEach);
        let g = groups.get(key);
        if (!g) {
          g = { key, label, labourHours: 0, lineCount: 0, entries: new Set() };
          groups.set(key, g);
        }
        g.labourHours += hours;
        g.lineCount += 1;
        g.entries.add(String(a.id));
        total += hours;
        lineCount += 1;
      }
    }
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { labourHours: round2(total), lineCount, entryCount: rows.length },
      groups: [...groups.values()]
        .map((g) => ({
          key: g.key,
          label: g.label,
          labourHours: round2(g.labourHours),
          lineCount: g.lineCount,
          entryCount: g.entries.size,
        }))
        .sort((x, y) => y.labourHours - x.labourHours || x.label.localeCompare(y.label)),
    };
  }

  /** One spreadsheet row per line of work (entries without lines get one row). */
  async exportCsv(ctx: FarmContext, q: ExportQueryDto): Promise<string> {
    const rows = await this.repo.list(this.filter(ctx, q), MAX_ANALYSIS_ROWS, 'asc');
    const header = [
      'Date', 'Entered by', 'Activity', 'Zone', 'Crop', 'Workers', 'Hours each',
      'Labour hours', 'Line notes', 'Description', 'Photos', 'Latitude', 'Longitude',
    ];
    const out: (string | number | null)[][] = [header];
    for (const a of rows) {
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
    }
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

type Line = ActivityRecord['lines'][number];

function groupKey(groupBy: ReportGroup, a: ActivityRecord, line: Line): { key: string; label: string } {
  switch (groupBy) {
    case 'zone':
      return line.zone
        ? { key: `zone:${line.zone.id}`, label: line.zone.name }
        : { key: 'zone:none', label: 'No zone' };
    case 'crop':
      return line.zone?.crop
        ? { key: `crop:${line.zone.crop.id}`, label: line.zone.crop.name }
        : { key: 'crop:none', label: 'No crop' };
    case 'activityType':
      return { key: `type:${line.activityType.id}`, label: line.activityType.name };
    case 'worker': {
      const label = enteredByLabel(a);
      return { key: `by:${a.worker?.id ?? a.enteredBy?.id ?? 'unknown'}`, label };
    }
    case 'month': {
      const month = a.activityDate.toISOString().slice(0, 7);
      return { key: `month:${month}`, label: month };
    }
  }
}
