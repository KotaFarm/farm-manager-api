import { Injectable } from '@nestjs/common';
import { HarvestQuality, PhotoSource, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Everything a harvest is shown with. */
import { PERSON } from '../../common/utils/audit';

export const HARVEST_INCLUDE = {
  crop: { select: { id: true, name: true, localName: true } },
  worker: { select: { id: true, name: true } },
  enteredBy: { select: { id: true, fullName: true, email: true } },
  editedBy: PERSON,
  photos: { orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.HarvestInclude;

export type HarvestRecord = Prisma.HarvestGetPayload<{ include: typeof HARVEST_INCLUDE }>;

export interface CreateHarvestInput {
  farmId: string;
  cropId: bigint;
  harvestDate: Date;
  weightKg: number;
  quality?: HarvestQuality;
  notes?: string;
  clientId?: string;
  workerId?: string;
  createdBy?: string;
  photos: { url: string; source?: PhotoSource; caption?: string }[];
}

export interface UpdateHarvestInput {
  harvestDate?: Date;
  cropId?: bigint;
  weightKg?: number;
  quality?: HarvestQuality | null;
  notes?: string | null;
  updatedBy?: string;
}

export interface HarvestFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  workerId?: string;
}

/** Data access for harvests. No rules here. */
@Injectable()
export class HarvestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(input: CreateHarvestInput) {
    return this.prisma.harvest.create({
      data: {
        farmId: input.farmId,
        cropId: input.cropId,
        harvestDate: input.harvestDate,
        weightKg: input.weightKg,
        quality: input.quality,
        notes: input.notes,
        clientId: input.clientId,
        workerId: input.workerId,
        createdBy: input.createdBy,
        photos: {
          create: input.photos.map((p, i) => ({
            url: p.url,
            source: p.source ?? PhotoSource.EXTERNAL,
            caption: p.caption,
            sortOrder: i,
          })),
        },
      },
      include: HARVEST_INCLUDE,
    });
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.harvest.findUnique({
      where: { farmId_clientId: { farmId, clientId } },
      include: HARVEST_INCLUDE,
    });
  }

  findById(farmId: string, id: bigint) {
    return this.prisma.harvest.findFirst({ where: { id, farmId }, select: { id: true, workerId: true, createdAt: true } });
  }

  /** The crop, if it belongs to this farm. */
  findCrop(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  /** Crops with kilograms harvested before entries were logged one by one. */
  cropBaselines(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, baselineKg: { gt: 0 } },
      select: { id: true, name: true, baselineKg: true },
    });
  }

  update(id: bigint, data: UpdateHarvestInput) {
    return this.prisma.harvest.update({ where: { id }, data, include: HARVEST_INCLUDE });
  }

  /** Photos go with it (cascade). */
  delete(id: bigint) {
    return this.prisma.harvest.delete({ where: { id } });
  }

  list(filter: HarvestFilter, take: number, order: 'asc' | 'desc' = 'desc') {
    return this.prisma.harvest.findMany({
      where: {
        farmId: filter.farmId,
        cropId: filter.cropId,
        workerId: filter.workerId,
        harvestDate: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
      },
      orderBy: [{ harvestDate: order }, { id: order }],
      take,
      include: HARVEST_INCLUDE,
    });
  }

  /** Public projection: only display fields. No notes (they can hold private remarks), no created_by / internal ids. */
  publicListForFarm(farmId: string, limit = 200) {
    return this.prisma.harvest.findMany({
      where: { farmId },
      orderBy: { harvestDate: 'desc' },
      take: limit,
      select: {
        harvestDate: true,
        weightKg: true,
        quality: true,
        crop: { select: { name: true, category: true } },
        photos: {
          select: { url: true, caption: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
  }
}
