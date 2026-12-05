import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AssistRepository {
  constructor(private readonly prisma: PrismaService) {}

  farmSlug(farmId: string) {
    return this.prisma.farm.findUnique({ where: { id: farmId }, select: { slug: true } });
  }

  /** Crops a harvest can be for: active, not trees (same as the harvest form's list). */
  harvestCrops(farmId: string) {
    return this.prisma.crop.findMany({
      where: { farmId, active: true, category: { not: 'TREE' } },
      select: { id: true, name: true, localName: true },
      orderBy: { name: 'asc' },
    });
  }

  /** What a work entry can name: active work types, fields and workers, one round trip. */
  workChoices(farmId: string) {
    return Promise.all([
      this.prisma.activityType.findMany({ where: { farmId, active: true }, select: { id: true, name: true, localName: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.zone.findMany({ where: { farmId, active: true }, select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.worker.findMany({ where: { farmId, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
  }

  /** Dollars spent since `from`, all farms. */
  async spentSince(from: Date): Promise<number> {
    const r = await this.prisma.assistCall.aggregate({ where: { createdAt: { gte: from } }, _sum: { costUsd: true } });
    return Number(r._sum.costUsd ?? 0);
  }

  /** This person's requests since `from`. */
  callsSince(userId: string, from: Date) {
    return this.prisma.assistCall.count({ where: { userId, createdAt: { gte: from } } });
  }

  /** The farm's requests since `from`, everyone together. */
  farmCallsSince(farmId: string, from: Date) {
    return this.prisma.assistCall.count({ where: { farmId, createdAt: { gte: from } } });
  }

  /** Counted before any check or call, with the estimated cost, so requests sent at once can't slip past the limits. */
  reserveCall(data: { farmId: string; userId: string; kind: string; costUsd: number }) {
    return this.prisma.assistCall.create({ data, select: { id: true } });
  }

  /** The real cost once Claude answered (0 when refused or failed: the request still counts). */
  settleCall(id: bigint, costUsd: number) {
    return this.prisma.assistCall.update({ where: { id }, data: { costUsd }, select: { id: true } });
  }
}
