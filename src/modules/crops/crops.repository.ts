import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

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

  create(farmId: string, name: string) {
    return this.prisma.crop.create({ data: { farmId, name } });
  }

  list(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, localName: true, category: true },
    });
  }
}
