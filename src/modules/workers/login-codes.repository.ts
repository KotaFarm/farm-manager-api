import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Data access for sign-in code requests (codes by SMS). No rules here. */
@Injectable()
export class LoginCodesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Count a code before it is sent (the send limits read these rows). */
  reserve(farmId: string, workerId: string, expiresAt: Date) {
    return this.prisma.loginCode.create({ data: { farmId, workerId, expiresAt }, select: { id: true, createdAt: true } });
  }

  /** Counts for the send limits, the worker's newest earlier code, and old rows pruned, in one round trip. */
  async usage(
    farmId: string,
    workerId: string,
    exceptId: bigint,
    since: { hour: Date; day: Date; month: Date; prune: Date },
  ) {
    const [workerHour, workerDay, farmDay, month, previous] = await Promise.all([
      this.prisma.loginCode.count({ where: { workerId, createdAt: { gte: since.hour } } }),
      this.prisma.loginCode.count({ where: { workerId, createdAt: { gte: since.day } } }),
      this.prisma.loginCode.count({ where: { farmId, createdAt: { gte: since.day } } }),
      this.prisma.loginCode.count({ where: { createdAt: { gte: since.month } } }),
      this.prisma.loginCode.findFirst({
        where: { workerId, id: { not: exceptId } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      this.prisma.loginCode.deleteMany({ where: { createdAt: { lt: since.prune } } }),
    ]);
    return { workerHour, workerDay, farmDay, month, previousAt: previous?.createdAt ?? null };
  }

  /** A code that was refused before sending: it never counts. */
  drop(id: bigint) {
    return this.prisma.loginCode.deleteMany({ where: { id } });
  }

  /** The worker's newest code request that is unused and not expired. */
  latestOpen(workerId: string, now: Date) {
    return this.prisma.loginCode.findFirst({
      where: { workerId, usedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  }

  /** Use the code up (first one wins); false when it was already used. */
  async markUsed(id: bigint, at: Date): Promise<boolean> {
    const { count } = await this.prisma.loginCode.updateMany({ where: { id, usedAt: null }, data: { usedAt: at } });
    return count === 1;
  }
}
