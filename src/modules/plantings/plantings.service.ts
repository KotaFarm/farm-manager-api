import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { editor, personLabel } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { updateOrConflict } from '../../common/http/if-match';
import { assertOwnReplay, replayed } from '../../common/http/replay';
import { ownFarmPhotos } from '../../common/utils/photos';
import { farmDay } from '../tasks/tasks.service';
import { UNLOGGED_DAYS, daysBefore, plantingNudges, type PlantingNudges } from './planting-check.logic';
import {
  PlantingsRepository,
  type PlantingRecord,
  type TreeCheckRecord,
  type TreeRecord,
} from './plantings.repository';
import type {
  CreatePlantingDto,
  CreateTreeCheckDto,
  CreateTreeDto,
  PlantingQueryDto,
  TreeQueryDto,
  UpdatePlantingDto,
  UpdateTreeDto,
} from './dto/planting.dto';

const DEFAULT_LIST_LIMIT = 50;

type Entered = { worker: { name: string } | null; enteredBy: { fullName: string | null; email: string | null } | null };
function enteredByLabel(r: Entered): string {
  return r.worker?.name ?? r.enteredBy?.fullName ?? r.enteredBy?.email ?? 'Unknown';
}

export function toPlantingView(p: PlantingRecord) {
  return {
    id: p.id,
    sowDate: p.sowDate,
    crop: p.crop,
    zone: p.zone,
    method: p.method,
    status: p.status,
    seedKg: p.seedKg === null ? null : Number(p.seedKg),
    saplings: p.saplings,
    notes: p.notes,
    clientId: p.clientId,
    enteredByLabel: enteredByLabel(p),
    editedByLabel: personLabel(p.editedBy),
    photos: p.photos,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    version: p.version,
  };
}

export function toTreeView(t: TreeRecord) {
  return {
    id: t.id,
    tag: t.tag,
    crop: t.crop,
    zone: t.zone,
    taggedDate: t.taggedDate,
    health: t.health,
    notes: t.notes,
    lastCheckDate: t.checks[0]?.checkDate ?? null,
    clientId: t.clientId,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    version: t.version,
    enteredByLabel: personLabel(t.enteredBy),
    editedByLabel: personLabel(t.editedBy),
  };
}

export function toCheckView(c: TreeCheckRecord) {
  return {
    id: c.id,
    treeId: c.treeId,
    checkDate: c.checkDate,
    notes: c.notes,
    clientId: c.clientId,
    enteredByLabel: enteredByLabel(c),
    photos: c.photos,
    createdAt: c.createdAt,
  };
}

/** Only "Still growing" was sent (maybe with photos): a check, not an edit. */
function onlyChecked(dto: UpdatePlantingDto): boolean {
  const { stillGrowing, photos: _photos, ...rest } = dto;
  return stillGrowing === true && Object.values(rest).every((v) => v === undefined);
}

/** Who is writing: a worker's id, or a member's user id. */
function author(ctx: FarmContext) {
  const p = ctx.principal;
  return { workerId: p.kind === 'worker' ? p.workerId : undefined, createdBy: p.kind === 'member' ? p.userId : undefined };
}

/** Rules for plantings, tagged trees and tree checks. */
@Injectable()
export class PlantingsService {
  constructor(private readonly repo: PlantingsRepository) {}

  // ── Plantings ──

  /** Record a planting. Safe to retry with the same clientId. */
  async createPlanting(ctx: FarmContext, dto: CreatePlantingDto) {
    const [existing] = await Promise.all([
      dto.clientId ? this.repo.findPlantingByClientId(ctx.farmId, dto.clientId) : null,
      this.checkRefs(ctx.farmId, dto.cropId, dto.zoneId),
    ]);
    if (existing) {
      assertOwnReplay(ctx.principal, existing);
      return replayed(toPlantingView(existing));
    }
    try {
      const created = await this.repo.createPlanting({
        farmId: ctx.farmId,
        cropId: BigInt(dto.cropId),
        zoneId: dto.zoneId ? BigInt(dto.zoneId) : undefined,
        sowDate: new Date(dto.sowDate),
        method: dto.method,
        seedKg: dto.seedKg,
        saplings: dto.saplings,
        notes: dto.notes?.trim() || undefined,
        clientId: dto.clientId,
        ...author(ctx),
        photos: ownFarmPhotos(ctx.farmId, dto.photos),
      });
      return toPlantingView(created);
    } catch (e) {
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findPlantingByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(toPlantingView(again));
      }
      throw e;
    }
  }

  /** Newest first. Workers only ever see their own. */
  async listPlantings(ctx: FarmContext, q: PlantingQueryDto, changedSince?: Date) {
    const p = ctx.principal;
    const rows = await this.repo.listPlantings(
      {
        farmId: ctx.farmId,
        from: q.from ? new Date(q.from) : undefined,
        to: q.to ? new Date(q.to) : undefined,
        cropId: q.cropId ? BigInt(q.cropId) : undefined,
        zoneId: q.zoneId ? BigInt(q.zoneId) : undefined,
        status: q.status,
        workerId: p.kind === 'worker' ? p.workerId : undefined,
        changedSince,
      },
      q.limit ?? DEFAULT_LIST_LIMIT,
    );
    return rows.map(toPlantingView);
  }

  /**
   * Today's planting check (`planting-check.logic.ts`): crops harvested
   * lately with no planting logged, and growing plantings that may be
   * finished. Only for people who can fix plantings (`field:write`).
   */
  async nudges(ctx: FarmContext, now = new Date()): Promise<PlantingNudges | null> {
    if (!ctx.permissions.includes('field:write')) return null;
    const today = farmDay(now);
    const { growing, harvested } = await this.repo.plantingSignals(ctx.farmId, daysBefore(today, UNLOGGED_DAYS));
    return plantingNudges(growing, harvested, today);
  }

  /**
   * `stillGrowing: true` records today as checked. Sent alone (or with
   * photos) it changes nothing else and leaves `updatedBy` alone, so the
   * AppSheet sync still owns the planting; any other field is an edit as
   * usual. `photos` are added (status photos), captioned by the change.
   */
  async updatePlanting(ctx: FarmContext, id: string, dto: UpdatePlantingDto, expected?: number, now = new Date()) {
    const [planting] = await Promise.all([
      this.repo.findPlanting(ctx.farmId, BigInt(id)),
      this.checkRefs(ctx.farmId, dto.cropId, dto.zoneId),
    ]);
    if (!planting) throw new NotFoundException('Planting not found');
    const caption = dto.status === 'FINISHED' ? 'Finished' : dto.stillGrowing ? 'Still growing' : 'Update';
    const photos = ownFarmPhotos(ctx.farmId, dto.photos).map((p) => ({ ...p, caption: p.caption ?? caption }));
    const updated = await updateOrConflict(expected, () => this.repo.updatePlanting(planting.id, {
      sowDate: dto.sowDate ? new Date(dto.sowDate) : undefined,
      cropId: dto.cropId ? BigInt(dto.cropId) : undefined,
      zoneId: dto.zoneId === undefined ? undefined : dto.zoneId === null ? null : BigInt(dto.zoneId),
      method: dto.method,
      status: dto.status,
      seedKg: dto.seedKg,
      saplings: dto.saplings,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      growingCheckedOn: dto.stillGrowing ? new Date(farmDay(now)) : undefined,
      updatedBy: onlyChecked(dto) ? undefined : editor(ctx.principal),
      photos,
    }, expected, ctx.farmId, planting._count.photos));
    return toPlantingView(updated);
  }

  async removePlanting(ctx: FarmContext, id: string) {
    const planting = await this.repo.findPlanting(ctx.farmId, BigInt(id));
    if (!planting) throw new NotFoundException('Planting not found');
    await this.repo.deletePlanting(ctx.farmId, planting.id);
  }

  // ── Trees ──

  async listTrees(ctx: FarmContext, q: TreeQueryDto, changedSince?: Date) {
    const rows = await this.repo.listTrees(
      ctx.farmId,
      q.cropId ? BigInt(q.cropId) : undefined,
      q.zoneId ? BigInt(q.zoneId) : undefined,
      changedSince,
    );
    return rows.map(toTreeView);
  }

  /** Tag a tree. Safe to retry with the same clientId. */
  async createTree(ctx: FarmContext, dto: CreateTreeDto) {
    const tag = dto.tag.trim();
    const [existing, taken] = await Promise.all([
      dto.clientId ? this.repo.findTreeByClientId(ctx.farmId, dto.clientId) : null,
      this.repo.findTreeByTag(ctx.farmId, tag),
      this.checkRefs(ctx.farmId, dto.cropId, dto.zoneId),
    ]);
    if (existing) return replayed(toTreeView(existing));
    if (taken) throw new ConflictException(`Tag ${tag} is already used`);
    try {
      const tree = await this.repo.createTree(ctx.farmId, {
        tag,
        cropId: BigInt(dto.cropId),
        zoneId: dto.zoneId ? BigInt(dto.zoneId) : undefined,
        taggedDate: dto.taggedDate ? new Date(dto.taggedDate) : undefined,
        health: dto.health,
        notes: dto.notes?.trim() || undefined,
        clientId: dto.clientId,
        createdBy: editor(ctx.principal),
      });
      return toTreeView(tree);
    } catch (e) {
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findTreeByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(toTreeView(again));
      }
      throw e;
    }
  }

  async updateTree(ctx: FarmContext, id: string, dto: UpdateTreeDto, expected?: number) {
    const tag = dto.tag?.trim();
    const [tree, taken] = await Promise.all([
      this.repo.findTree(ctx.farmId, BigInt(id)),
      tag ? this.repo.findTreeByTag(ctx.farmId, tag) : null,
      this.checkRefs(ctx.farmId, dto.cropId, dto.zoneId),
    ]);
    if (!tree) throw new NotFoundException('Tree not found');
    if (taken && taken.id !== tree.id) throw new ConflictException(`Tag ${tag} is already used`);
    const updated = await updateOrConflict(expected, () => this.repo.updateTree(tree.id, {
      tag,
      cropId: dto.cropId ? BigInt(dto.cropId) : undefined,
      zoneId: dto.zoneId === undefined ? undefined : dto.zoneId === null ? null : BigInt(dto.zoneId),
      taggedDate: dto.taggedDate === undefined ? undefined : dto.taggedDate === null ? null : new Date(dto.taggedDate),
      health: dto.health,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      updatedBy: editor(ctx.principal),
    }, expected));
    return toTreeView(updated);
  }

  // ── Tree checks ──

  async listChecks(ctx: FarmContext, treeId: string) {
    const tree = await this.repo.findTree(ctx.farmId, BigInt(treeId));
    if (!tree) throw new NotFoundException('Tree not found');
    return (await this.repo.listChecks(ctx.farmId, tree.id, ownOnly(ctx))).map(toCheckView);
  }

  /** Every check on the farm, newest first, for the owner's offline copy (a worker: only their own). */
  async listAllChecks(ctx: FarmContext, take: number, savedSince?: Date) {
    return (await this.repo.listAllChecks(ctx.farmId, take, savedSince, ownOnly(ctx))).map(toCheckView);
  }

  /** Record a look at a tree (photos, notes, health). Safe to retry. */
  async createCheck(ctx: FarmContext, treeId: string, dto: CreateTreeCheckDto) {
    const [tree, existing] = await Promise.all([
      this.repo.findTree(ctx.farmId, BigInt(treeId)),
      dto.clientId ? this.repo.findCheckByClientId(ctx.farmId, dto.clientId) : null,
    ]);
    if (existing) {
      assertOwnReplay(ctx.principal, existing);
      return replayed(toCheckView(existing));
    }
    if (!tree) throw new NotFoundException('Tree not found');
    try {
      const check = await this.repo.createCheck(
        {
          farmId: ctx.farmId,
          treeId: tree.id,
          checkDate: new Date(dto.checkDate),
          notes: dto.notes?.trim() || undefined,
          clientId: dto.clientId,
          ...author(ctx),
          photos: ownFarmPhotos(ctx.farmId, dto.photos),
        },
        dto.health,
      );
      return toCheckView(check);
    } catch (e) {
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findCheckByClientId(ctx.farmId, dto.clientId);
        if (again) {
          assertOwnReplay(ctx.principal, again);
          return replayed(toCheckView(again));
        }
      }
      throw e;
    }
  }

  /** A crop or zone id from the client must be this farm's. */
  private async checkRefs(farmId: string, cropId?: string, zoneId?: string | null) {
    const [crop, zone] = await Promise.all([
      cropId ? this.repo.findCrop(farmId, BigInt(cropId)) : undefined,
      zoneId ? this.repo.findZone(farmId, BigInt(zoneId)) : undefined,
    ]);
    if (crop === null) throw new BadRequestException('Unknown crop');
    if (zone === null) throw new BadRequestException('Unknown zone');
  }
}

/** Workers only ever see their own entries: the worker's id to filter by, else undefined (everyone's). */
function ownOnly(ctx: FarmContext): string | undefined {
  return ctx.principal.kind === 'worker' ? ctx.principal.workerId : undefined;
}
