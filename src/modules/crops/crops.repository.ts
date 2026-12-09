import { Injectable } from '@nestjs/common';
import type { CropCategory, StockOverride } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const PICK = { id: true, name: true, localName: true, category: true } as const;

/** What the Crops screen (members only) sees: PICK plus `active`, the owner's `notes`, the public `description` (and its Hindi `localDescription`) / `shelfLifeDays` / `stockOverride`. Pickers never get notes. */
const MANAGE = { ...PICK, active: true, notes: true, description: true, localDescription: true, shelfLifeDays: true, stockOverride: true } as const;

/** Records that point at a crop. A crop with any of these is hidden, never deleted. */
const USES = { harvests: true, sales: true, plantings: true, trees: true, zones: true } as const;

/** Data access for the crop master list. No business rules here. */
@Injectable()
export class CropsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Match a crop by its canonical name OR any of its aliases (case-insensitive). */
  findByNameOrAlias(farmId: string, name: string) {
    return this.prisma.crop.findFirst({
      where: {
        farmId,
        OR: [
          { name: { equals: name, mode: 'insensitive' } },
          { aliases: { some: { alias: { equals: name, mode: 'insensitive' } } } },
        ],
      },
    });
  }

  create(farmId: string, name: string, localName: string | null = null) {
    return this.prisma.crop.create({ data: { farmId, name, localName } });
  }

  /** Active crops, each with how many harvests the farm logged since `since` (one query). */
  list(farmId: string, since: Date) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true },
      orderBy: { name: 'asc' },
      select: { ...PICK, _count: { select: { harvests: { where: { harvestDate: { gte: since } } } } } },
    });
  }

  /** Every crop, hidden ones too, with how many records use each. */
  listAll(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId },
      orderBy: { name: 'asc' },
      select: { ...MANAGE, _count: { select: USES } },
    });
  }

  find(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({
      where: { id, farmId },
      select: { ...MANAGE, _count: { select: USES } },
    });
  }

  add(farmId: string, data: { name: string; localName?: string | null; category?: CropCategory; notes?: string | null; description?: string | null; localDescription?: string | null; shelfLifeDays?: number | null }) {
    return this.prisma.crop.create({ data: { farmId, ...data }, select: MANAGE });
  }

  /** One write: the new values, plus `keepAlias` (the old name) as an alias if it isn't one yet. */
  update(
    id: bigint,
    data: { name?: string; localName?: string | null; category?: CropCategory; notes?: string | null; description?: string | null; localDescription?: string | null; shelfLifeDays?: number | null; stockOverride?: StockOverride | null; active?: boolean },
    keepAlias?: string,
  ) {
    return this.prisma.crop.update({
      where: { id },
      data: {
        ...data,
        ...(keepAlias
          ? {
              aliases: {
                connectOrCreate: {
                  where: { cropId_alias: { cropId: id, alias: keepAlias } },
                  create: { alias: keepAlias },
                },
              },
            }
          : {}),
      },
      select: MANAGE,
    });
  }

  delete(id: bigint) {
    return this.prisma.crop.delete({ where: { id } });
  }
}
