import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const ORDER = [{ sortOrder: 'asc' as const }, { name: 'asc' as const }];

/** Data access for zones and activity types. No rules here. */
@Injectable()
export class CatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  listZones(farmId: string, includeInactive: boolean) {
    return this.prisma.zone.findMany({
      where: { farmId, ...(includeInactive ? {} : { active: true }) },
      orderBy: ORDER,
      include: { crop: { select: { id: true, name: true } } },
    });
  }

  findZone(farmId: string, id: bigint) {
    return this.prisma.zone.findFirst({ where: { id, farmId } });
  }

  createZone(farmId: string, data: { name: string; localName?: string; cropId?: bigint; area?: number; description?: string; sortOrder?: number }) {
    return this.prisma.zone.create({
      data: { farmId, ...data },
      include: { crop: { select: { id: true, name: true } } },
    });
  }

  updateZone(
    id: bigint,
    data: {
      name?: string;
      localName?: string | null;
      cropId?: bigint | null;
      area?: number | null;
      description?: string | null;
      active?: boolean;
      sortOrder?: number;
    },
  ) {
    return this.prisma.zone.update({
      where: { id },
      data,
      include: { crop: { select: { id: true, name: true } } },
    });
  }

  /** Saves Hindi names for several zones in one transaction. */
  setZoneLocalNames(zones: { id: bigint; localName: string }[]) {
    return this.prisma.$transaction(zones.map((z) => this.prisma.zone.update({ where: { id: z.id }, data: { localName: z.localName } })));
  }

  findCrop(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({ where: { id, farmId } });
  }

  listActivityTypes(farmId: string, includeInactive: boolean) {
    return this.prisma.activityType.findMany({
      where: { farmId, ...(includeInactive ? {} : { active: true }) },
      orderBy: ORDER,
    });
  }

  findActivityType(farmId: string, id: bigint) {
    return this.prisma.activityType.findFirst({ where: { id, farmId } });
  }

  createActivityType(
    farmId: string,
    data: { name: string; localName?: string; icon?: string; sortOrder?: number },
  ) {
    return this.prisma.activityType.create({ data: { farmId, ...data } });
  }

  updateActivityType(
    id: bigint,
    data: { name?: string; localName?: string; icon?: string; active?: boolean; sortOrder?: number },
  ) {
    return this.prisma.activityType.update({ where: { id }, data });
  }
}
