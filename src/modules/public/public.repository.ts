import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface PublicRange {
  farmId: string;
  from?: Date;
  to?: Date;
}

/**
 * What the public may see of a harvest: date, crop, kg, grade and photos.
 * Never notes (they can hold private remarks) or who entered it.
 */
export const PUBLIC_HARVEST_SELECT = {
  id: true,
  harvestDate: true,
  weightKg: true,
  quality: true,
  crop: { select: { id: true, name: true, category: true } },
  photos: { select: { url: true, caption: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.HarvestSelect;

export type PublicHarvestRow = Prisma.HarvestGetPayload<{ select: typeof PUBLIC_HARVEST_SELECT }>;

function where(r: PublicRange): Prisma.HarvestWhereInput {
  return {
    farmId: r.farmId,
    harvestDate: r.from || r.to ? { gte: r.from, lte: r.to } : undefined,
  };
}

/** Data access for the public read-only API. No rules here. */
@Injectable()
export class PublicRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** An active farm by its slug. */
  findFarm(slug: string) {
    return this.prisma.farm.findFirst({
      where: { slug, isActive: true },
      select: { id: true, slug: true, name: true, timezone: true },
    });
  }

  /** The farm's first logged harvest date, if any. */
  firstHarvest(farmId: string) {
    return this.prisma.harvest.findFirst({
      where: { farmId },
      orderBy: { harvestDate: 'asc' },
      select: { harvestDate: true },
    });
  }

  /** Newest first; `take` rows after the harvest `cursor` (exclusive). */
  listHarvests(range: PublicRange, take: number, cursor?: bigint) {
    return this.prisma.harvest.findMany({
      where: where(range),
      orderBy: [{ harvestDate: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
      select: PUBLIC_HARVEST_SELECT,
    });
  }

  /** Just what totals need, oldest first. */
  harvestAmounts(range: PublicRange, take: number) {
    return this.prisma.harvest.findMany({
      where: where(range),
      orderBy: [{ harvestDate: 'asc' }, { id: 'asc' }],
      take,
      select: { harvestDate: true, weightKg: true, crop: { select: { id: true, name: true } } },
    });
  }

  /** Crops with kilograms harvested before entries were logged one by one. */
  cropBaselines(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, baselineKg: { gt: 0 } },
      select: { id: true, name: true, baselineKg: true },
    });
  }

  /** The farm's crops in use, by name. */
  listCrops(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, localName: true, category: true },
    });
  }
}
