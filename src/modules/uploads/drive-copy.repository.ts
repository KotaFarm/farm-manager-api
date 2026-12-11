import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const SEEN = { takenAt: true, createdAt: true } as const;

/** Finds one of the farm's photos by its address, in each photo table. Prisma calls only. */
@Injectable()
export class DriveCopyRepository {
  constructor(private readonly prisma: PrismaService) {}

  farmSlug(farmId: string) {
    return this.prisma.farm.findUnique({ where: { id: farmId }, select: { slug: true } });
  }

  findPhoto(farmId: string, url: string) {
    return Promise.all([
      this.prisma.activityPhoto.findFirst({ where: { url, activity: { farmId } }, select: SEEN }),
      this.prisma.harvestPhoto.findFirst({ where: { url, harvest: { farmId } }, select: SEEN }),
      this.prisma.photo.findFirst({ where: { url, farmId }, select: { ...SEEN, treeCheckId: true, taskId: true, expenseId: true } }),
    ]);
  }
}
