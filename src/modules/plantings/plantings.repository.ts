import { Injectable } from '@nestjs/common';
import { PlantingMethod, PlantingStatus, Prisma, TreeHealth } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { versionedWhere } from '../../common/http/if-match';

import { PERSON } from '../../common/utils/audit';
import { photoColumns, type PhotoRow } from '../../common/utils/photos';
import { noteDeletion } from '../../common/utils/deletions';
import type { GrowingPlanting, HarvestedCrop } from './planting-check.logic';

const PHOTOS = { orderBy: { sortOrder: 'asc' }, select: { url: true, caption: true, takenAt: true } } as const;
const CROP = { select: { id: true, name: true, localName: true } } as const;
const ZONE = { select: { id: true, name: true } } as const;

export const PLANTING_INCLUDE = {
  crop: CROP,
  zone: ZONE,
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  editedBy: PERSON,
  photos: PHOTOS,
} satisfies Prisma.PlantingInclude;

export type PlantingRecord = Prisma.PlantingGetPayload<{ include: typeof PLANTING_INCLUDE }>;

export const TREE_INCLUDE = {
  crop: CROP,
  zone: ZONE,
  checks: { orderBy: [{ checkDate: 'desc' }, { id: 'desc' }], take: 1, select: { checkDate: true } },
  enteredBy: PERSON,
  editedBy: PERSON,
} satisfies Prisma.TreeInclude;

export type TreeRecord = Prisma.TreeGetPayload<{ include: typeof TREE_INCLUDE }>;

export const CHECK_INCLUDE = {
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  photos: PHOTOS,
} satisfies Prisma.TreeCheckInclude;

export type TreeCheckRecord = Prisma.TreeCheckGetPayload<{ include: typeof CHECK_INCLUDE }>;

export type PhotoData = PhotoRow;

export interface CreatePlantingInput {
  farmId: string;
  cropId: bigint;
  zoneId?: bigint;
  sowDate: Date;
  method?: PlantingMethod;
  seedKg?: number;
  saplings?: number;
  notes?: string;
  clientId?: string;
  workerId?: string;
  createdBy?: string;
  photos: PhotoData[];
}

export interface UpdatePlantingInput {
  sowDate?: Date;
  cropId?: bigint;
  zoneId?: bigint | null;
  method?: PlantingMethod | null;
  status?: PlantingStatus | null;
  seedKg?: number | null;
  saplings?: number | null;
  notes?: string | null;
  growingCheckedOn?: Date;
  updatedBy?: string;
  /** Photos added with this change (status photos); old ones stay. */
  photos?: PhotoData[];
}

interface SignalPlanting {
  id: bigint;
  cropId: bigint;
  cropName: string;
  cropLocalName: string | null;
  zoneId: bigint | null;
  zoneName: string | null;
  sowDate: string;
  growingCheckedOn: string | null;
  lastHarvest: string | null;
  treeCrop: boolean;
}

interface SignalCrop {
  cropId: bigint;
  cropName: string;
  cropLocalName: string | null;
  lastHarvest: string;
  covered: boolean;
  treeCrop: boolean;
}

export interface PlantingFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  zoneId?: bigint;
  status?: PlantingStatus;
  workerId?: string;
  /** Only rows saved or changed after this. */
  changedSince?: Date;
}

export interface TreeInput {
  tag?: string;
  cropId?: bigint;
  zoneId?: bigint | null;
  taggedDate?: Date | null;
  health?: TreeHealth | null;
  notes?: string | null;
  updatedBy?: string;
}

export interface CreateTreeInput {
  tag: string;
  cropId: bigint;
  zoneId?: bigint;
  taggedDate?: Date;
  health?: TreeHealth;
  notes?: string;
  clientId?: string;
  createdBy?: string;
}

export interface CreateCheckInput {
  farmId: string;
  treeId: bigint;
  checkDate: Date;
  notes?: string;
  clientId?: string;
  workerId?: string;
  createdBy?: string;
  photos: PhotoData[];
}

function photoRows(farmId: string, photos: PhotoData[]) {
  return photos.map((p, i) => ({ farmId, ...photoColumns(p, i) }));
}

/** Data access for plantings, trees and tree checks. No rules here. */
@Injectable()
export class PlantingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The crop / zone, if it belongs to this farm. */
  findCrop(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  findZone(farmId: string, id: bigint) {
    return this.prisma.zone.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  // ── Plantings ──

  createPlanting({ photos, ...data }: CreatePlantingInput) {
    return this.prisma.planting.create({
      data: { ...data, photos: { create: photoRows(data.farmId, photos) } },
      include: PLANTING_INCLUDE,
    });
  }

  findPlantingByClientId(farmId: string, clientId: string) {
    return this.prisma.planting.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: PLANTING_INCLUDE });
  }

  /** With how many photos it has, so photos added later go after them. */
  findPlanting(farmId: string, id: bigint) {
    return this.prisma.planting.findFirst({ where: { id, farmId }, select: { id: true, _count: { select: { photos: true } } } });
  }

  /**
   * `expected`: apply only if the row still has this version (else Prisma's P2025).
   * `photos` are added after the `after` photos it already has.
   */
  updatePlanting(id: bigint, { photos, ...data }: UpdatePlantingInput, expected?: number, farmId = '', after = 0) {
    return this.prisma.planting.update({
      where: versionedWhere(id, expected),
      data: {
        ...data,
        version: { increment: 1 },
        ...(photos?.length ? { photos: { create: photos.map((p, i) => ({ farmId, ...photoColumns(p, after + i) })) } } : {}),
      },
      include: PLANTING_INCLUDE,
    });
  }

  /** Photos go with it (cascade). */
  deletePlanting(farmId: string, id: bigint) {
    return this.prisma.$transaction([
      this.prisma.planting.delete({ where: { id } }),
      ...noteDeletion(this.prisma, farmId, 'planting', id),
    ]);
  }

  listPlantings(f: PlantingFilter, take: number) {
    return this.prisma.planting.findMany({
      where: {
        farmId: f.farmId,
        cropId: f.cropId,
        zoneId: f.zoneId,
        status: f.status,
        workerId: f.workerId,
        sowDate: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
        updatedAt: f.changedSince ? { gt: f.changedSince } : undefined,
      },
      orderBy: [{ sowDate: 'desc' }, { id: 'desc' }],
      take,
      include: PLANTING_INCLUDE,
    });
  }

  /**
   * What Today's planting check needs, in two queries: every growing
   * planting with its crop's latest harvest since it was sown, and every
   * crop harvested since `since` with whether a planting covers its latest
   * harvest (one growing, or one sown before it and finished after it).
   * `treeCrop`: category TREE or any tagged tree of that crop.
   */
  async plantingSignals(farmId: string, since: string): Promise<{ growing: GrowingPlanting[]; harvested: HarvestedCrop[] }> {
    const p = this.prisma;
    const treeCrop = Prisma.sql`(c.category = 'TREE' OR EXISTS (SELECT 1 FROM trees t WHERE t.farm_id = c.farm_id AND t.crop_id = c.id))`;
    const [growing, harvested] = await Promise.all([
      p.$queryRaw<SignalPlanting[]>`
        SELECT pl.id, c.id AS "cropId", c.name AS "cropName", c.local_name AS "cropLocalName",
               z.id AS "zoneId", z.name AS "zoneName",
               to_char(pl.sow_date, 'YYYY-MM-DD') AS "sowDate",
               to_char(pl.growing_checked_on, 'YYYY-MM-DD') AS "growingCheckedOn",
               (SELECT to_char(MAX(h.harvest_date), 'YYYY-MM-DD') FROM harvests h
                 WHERE h.farm_id = pl.farm_id AND h.crop_id = pl.crop_id AND h.harvest_date >= pl.sow_date) AS "lastHarvest",
               ${treeCrop} AS "treeCrop"
        FROM plantings pl JOIN crops c ON c.id = pl.crop_id LEFT JOIN zones z ON z.id = pl.zone_id
        WHERE pl.farm_id = ${farmId}::uuid AND (pl.status IS NULL OR pl.status <> 'FINISHED')
        ORDER BY pl.sow_date, pl.id`,
      p.$queryRaw<SignalCrop[]>`
        SELECT c.id AS "cropId", c.name AS "cropName", c.local_name AS "cropLocalName",
               to_char(h.last, 'YYYY-MM-DD') AS "lastHarvest",
               EXISTS (SELECT 1 FROM plantings pl WHERE pl.farm_id = c.farm_id AND pl.crop_id = c.id AND pl.sow_date <= h.last
                         AND (pl.status IS NULL OR pl.status <> 'FINISHED' OR (pl.updated_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date >= h.last)) AS covered,
               ${treeCrop} AS "treeCrop"
        FROM (SELECT crop_id, MAX(harvest_date) AS last FROM harvests
               WHERE farm_id = ${farmId}::uuid AND harvest_date >= ${since}::date GROUP BY crop_id) h
        JOIN crops c ON c.id = h.crop_id
        ORDER BY h.last DESC, c.name`,
    ]);
    const crop = (r: { cropId: bigint; cropName: string; cropLocalName: string | null }) => ({ id: r.cropId, name: r.cropName, localName: r.cropLocalName });
    return {
      growing: growing.map((r) => ({
        id: r.id,
        crop: crop(r),
        zone: r.zoneId === null ? null : { id: r.zoneId, name: r.zoneName as string },
        sowDate: r.sowDate,
        lastHarvest: r.lastHarvest,
        growingCheckedOn: r.growingCheckedOn,
        treeCrop: r.treeCrop,
      })),
      harvested: harvested.map((r) => ({ crop: crop(r), lastHarvest: r.lastHarvest, covered: r.covered, treeCrop: r.treeCrop })),
    };
  }

  // ── Trees ──

  /** `changedSince`: only trees changed, or checked, after it (a new check moves the last check date). */
  listTrees(farmId: string, cropId?: bigint, zoneId?: bigint, changedSince?: Date) {
    return this.prisma.tree.findMany({
      where: {
        farmId,
        cropId,
        zoneId,
        OR: changedSince ? [{ updatedAt: { gt: changedSince } }, { checks: { some: { createdAt: { gt: changedSince } } } }] : undefined,
      },
      orderBy: [{ tag: 'asc' }, { id: 'asc' }],
      include: TREE_INCLUDE,
    });
  }

  findTree(farmId: string, id: bigint) {
    return this.prisma.tree.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  findTreeByTag(farmId: string, tag: string) {
    return this.prisma.tree.findUnique({ where: { farmId_tag: { farmId, tag } }, select: { id: true } });
  }

  findTreeByClientId(farmId: string, clientId: string) {
    return this.prisma.tree.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: TREE_INCLUDE });
  }

  createTree(farmId: string, data: CreateTreeInput) {
    return this.prisma.tree.create({ data: { farmId, ...data }, include: TREE_INCLUDE });
  }

  /** `expected`: apply only if the row still has this version (else Prisma's P2025). */
  updateTree(id: bigint, data: TreeInput, expected?: number) {
    return this.prisma.tree.update({
      where: versionedWhere(id, expected),
      data: { ...data, version: { increment: 1 } },
      include: TREE_INCLUDE,
    });
  }

  // ── Tree checks ──

  listChecks(farmId: string, treeId: bigint, workerId?: string) {
    return this.prisma.treeCheck.findMany({
      where: { farmId, treeId, workerId },
      orderBy: [{ checkDate: 'desc' }, { id: 'desc' }],
      include: CHECK_INCLUDE,
    });
  }

  /** Every check on the farm, newest first (the owner's offline copy). */
  listAllChecks(farmId: string, take: number, savedSince?: Date, workerId?: string) {
    return this.prisma.treeCheck.findMany({
      where: { farmId, workerId, createdAt: savedSince ? { gt: savedSince } : undefined },
      orderBy: [{ checkDate: 'desc' }, { id: 'desc' }],
      take,
      include: CHECK_INCLUDE,
    });
  }

  findCheckByClientId(farmId: string, clientId: string) {
    return this.prisma.treeCheck.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: CHECK_INCLUDE });
  }

  /** Saves the check and, when given, the tree's new health, together. */
  async createCheck({ photos, ...data }: CreateCheckInput, health?: TreeHealth) {
    const create = this.prisma.treeCheck.create({
      data: { ...data, photos: { create: photoRows(data.farmId, photos) } },
      include: CHECK_INCLUDE,
    });
    if (!health) return create;
    const [check] = await this.prisma.$transaction([
      create,
      this.prisma.tree.update({ where: { id: data.treeId }, data: { health, version: { increment: 1 } } }),
    ]);
    return check;
  }
}
