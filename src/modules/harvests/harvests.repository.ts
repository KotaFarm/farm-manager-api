import { Injectable } from '@nestjs/common';
import { HarvestQuality, PhotoSource } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreateHarvestInput {
  farmId: string;
  cropId: bigint;
  harvestDate: Date;
  weightKg: number;
  quality?: HarvestQuality;
  unitCount?: number;
  unitLabel?: string;
  notes?: string;
  createdBy?: string;
  photos?: { url: string; source?: PhotoSource; caption?: string }[];
}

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
        unitCount: input.unitCount,
        unitLabel: input.unitLabel,
        notes: input.notes,
        createdBy: input.createdBy,
        photos: input.photos?.length
          ? {
              create: input.photos.map((p, i) => ({
                url: p.url,
                source: p.source ?? PhotoSource.EXTERNAL,
                caption: p.caption,
                sortOrder: i,
              })),
            }
          : undefined,
      },
      include: { crop: true, photos: true },
    });
  }

  listForFarm(farmId: string, limit = 100) {
    return this.prisma.harvest.findMany({
      where: { farmId },
      orderBy: { harvestDate: 'desc' },
      take: limit,
      include: { crop: true, photos: true },
    });
  }

  /** Public projection: only display fields, no created_by / internal ids. */
  publicListForFarm(farmId: string, limit = 200) {
    return this.prisma.harvest.findMany({
      where: { farmId },
      orderBy: { harvestDate: 'desc' },
      take: limit,
      select: {
        harvestDate: true,
        weightKg: true,
        quality: true,
        notes: true,
        crop: { select: { name: true, category: true } },
        photos: {
          select: { url: true, caption: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
  }
}
