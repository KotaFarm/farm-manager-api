import { Injectable } from '@nestjs/common';
import { PhotoSource, PlantingMethod, PlantingStatus, Prisma, TreeHealth } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

import { PERSON } from '../../common/utils/audit';

const PHOTOS = { orderBy: { sortOrder: 'asc' }, select: { url: true, caption: true } } as const;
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

export interface PhotoData {
  url: string;
  source?: PhotoSource;
  caption?: string;
}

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
  updatedBy?: string;
}

export interface PlantingFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  zoneId?: bigint;
  status?: PlantingStatus;
  workerId?: string;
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
  return photos.map((p, i) => ({ farmId, url: p.url, source: p.source ?? PhotoSource.EXTERNAL, caption: p.caption, sortOrder: i }));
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

  findPlanting(farmId: string, id: bigint) {
    return this.prisma.planting.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  updatePlanting(id: bigint, data: UpdatePlantingInput) {
    return this.prisma.planting.update({ where: { id }, data, include: PLANTING_INCLUDE });
  }

  /** Photos go with it (cascade). */
  deletePlanting(id: bigint) {
    return this.prisma.planting.delete({ where: { id } });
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
      },
      orderBy: [{ sowDate: 'desc' }, { id: 'desc' }],
      take,
      include: PLANTING_INCLUDE,
    });
  }

  // ── Trees ──

  listTrees(farmId: string, cropId?: bigint, zoneId?: bigint) {
    return this.prisma.tree.findMany({
      where: { farmId, cropId, zoneId },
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

  updateTree(id: bigint, data: TreeInput) {
    return this.prisma.tree.update({ where: { id }, data, include: TREE_INCLUDE });
  }

  // ── Tree checks ──

  listChecks(farmId: string, treeId: bigint) {
    return this.prisma.treeCheck.findMany({
      where: { farmId, treeId },
      orderBy: [{ checkDate: 'desc' }, { id: 'desc' }],
      include: CHECK_INCLUDE,
    });
  }

  /** Every check on the farm, newest first (the owner's offline copy). */
  listAllChecks(farmId: string, take: number) {
    return this.prisma.treeCheck.findMany({
      where: { farmId },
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
      this.prisma.tree.update({ where: { id: data.treeId }, data: { health } }),
    ]);
    return check;
  }
}
