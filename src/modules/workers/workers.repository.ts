import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Data access for workers and farm join codes. No rules here. */
@Injectable()
export class WorkersRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(farmId: string) {
    return this.prisma.worker.findMany({ where: { farmId }, orderBy: { name: 'asc' } });
  }

  listActive(farmId: string) {
    return this.prisma.worker.findMany({
      where: { farmId, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  findById(id: string) {
    return this.prisma.worker.findUnique({ where: { id } });
  }

  findInFarm(farmId: string, id: string) {
    return this.prisma.worker.findFirst({ where: { id, farmId } });
  }

  create(farmId: string, name: string, pinHash: string, permissions?: string[]) {
    return this.prisma.worker.create({ data: { farmId, name, pinHash, permissions } });
  }

  update(
    id: string,
    data: {
      name?: string;
      pinHash?: string;
      active?: boolean;
      permissions?: string[];
      bumpTokenVersion?: boolean;
      clearLock?: boolean;
    },
  ) {
    return this.prisma.worker.update({
      where: { id },
      data: {
        name: data.name,
        pinHash: data.pinHash,
        active: data.active,
        permissions: data.permissions,
        tokenVersion: data.bumpTokenVersion ? { increment: 1 } : undefined,
        ...(data.clearLock ? { failedPinAttempts: 0, lockedUntil: null } : {}),
      },
    });
  }

  /** Atomically count one more wrong PIN; returns the updated worker. */
  incrementFailedPin(id: string) {
    return this.prisma.worker.update({
      where: { id },
      data: { failedPinAttempts: { increment: 1 } },
    });
  }

  lock(id: string, until: Date) {
    return this.prisma.worker.update({
      where: { id },
      data: { lockedUntil: until, failedPinAttempts: 0 },
    });
  }

  recordLogin(id: string) {
    return this.prisma.worker.update({
      where: { id },
      data: { failedPinAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
  }

  upsertJoinCode(farmId: string, code: string, codeHash: string) {
    return this.prisma.workerJoinCode.upsert({
      where: { farmId },
      update: { code, codeHash, createdAt: new Date() },
      create: { farmId, code, codeHash },
    });
  }

  findJoinCode(farmId: string) {
    return this.prisma.workerJoinCode.findUnique({ where: { farmId } });
  }

  /** The active farm a join code belongs to, or null. */
  async findFarmByJoinCode(codeHash: string) {
    const row = await this.prisma.workerJoinCode.findFirst({
      where: { codeHash, farm: { isActive: true } },
      include: { farm: true },
    });
    return row?.farm ?? null;
  }
}
