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
      select: { id: true, name: true, phone: true },
    });
  }

  findById(id: string) {
    return this.prisma.worker.findUnique({ where: { id } });
  }

  /** The worker with their farm, for renewing a login. */
  findWithFarm(id: string) {
    return this.prisma.worker.findUnique({ where: { id }, include: { farm: true } });
  }

  findInFarm(farmId: string, id: string) {
    return this.prisma.worker.findFirst({ where: { id, farmId } });
  }

  /** A worker here (on or off) with this Gmail who has signed in with Google. */
  findLinkedByEmail(farmId: string, email: string) {
    return this.prisma.worker.findFirst({
      where: { farmId, email: { equals: email, mode: 'insensitive' }, authUserId: { not: null } },
      select: { authUserId: true },
    });
  }

  /**
   * Whether this email already has a role on the farm (a member or an
   * invite on People & roles). Such an account signs in to the owner app.
   */
  async hasMemberRole(farmId: string, email: string): Promise<boolean> {
    const match = { equals: email, mode: 'insensitive' as const };
    const [invite, member] = await Promise.all([
      this.prisma.userInvite.findFirst({ where: { farmId, email: match }, select: { id: true } }),
      this.prisma.farmMembership.findFirst({ where: { farmId, user: { email: match } }, select: { id: true } }),
    ]);
    return !!(invite || member);
  }

  create(
    farmId: string,
    name: string,
    pinHash: string,
    pinDigits: number,
    permissions?: string[],
    email?: string | null,
    phone?: string | null,
  ) {
    return this.prisma.worker.create({ data: { farmId, name, pinHash, pinDigits, permissions, email, phone } });
  }

  /**
   * Active workers on active farms that this Google account may sign in
   * as: already linked to the account, or with its email typed by an owner.
   */
  findForGoogle(authUserId: string, email: string | null) {
    return this.prisma.worker.findMany({
      where: {
        active: true,
        farm: { isActive: true },
        OR: [{ authUserId }, ...(email ? [{ email }] : [])],
      },
      include: { farm: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Remember which Google account this worker signs in with. */
  linkGoogle(id: string, authUserId: string, email: string | null) {
    return this.prisma.worker.update({
      where: { id },
      data: { authUserId, ...(email ? { email } : {}), failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0, lastLoginAt: new Date() },
    });
  }

  update(
    id: string,
    data: {
      name?: string;
      pinHash?: string;
      pinDigits?: number;
      active?: boolean;
      permissions?: string[];
      /** A new Gmail (null clears it); the old Google link is dropped with it. */
      email?: string | null;
      /** Mobile number (E.164) for sign-in codes; null clears it. */
      phone?: string | null;
      bumpTokenVersion?: boolean;
      clearLock?: boolean;
    },
  ) {
    return this.prisma.worker.update({
      where: { id },
      data: {
        name: data.name,
        pinHash: data.pinHash,
        pinDigits: data.pinDigits,
        active: data.active,
        permissions: data.permissions,
        ...(data.email !== undefined ? { email: data.email, authUserId: null } : {}),
        phone: data.phone,
        tokenVersion: data.bumpTokenVersion ? { increment: 1 } : undefined,
        ...(data.clearLock ? { failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0 } : {}),
      },
    });
  }

  /**
   * Count a PIN try before the PIN is checked, in one atomic update that
   * only succeeds while the worker is under `max` tries and not locked.
   * Checking first and counting after let a burst of parallel guesses all
   * slip past the lock. False = no tries left.
   */
  async reservePinTry(id: string, max: number): Promise<boolean> {
    const { count } = await this.prisma.worker.updateMany({
      where: {
        id,
        failedPinAttempts: { lt: max },
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
      },
      data: { failedPinAttempts: { increment: 1 } },
    });
    return count === 1;
  }

  /** Lock until `until`, and count one more lock in a row (the next one lasts longer). */
  lock(id: string, until: Date) {
    return this.prisma.worker.update({
      where: { id },
      data: { lockedUntil: until, failedPinAttempts: 0, pinLockouts: { increment: 1 } },
    });
  }

  /** A good PIN login: clear failures and locks, remember the PIN's length. */
  recordLogin(id: string, pinDigits: number) {
    return this.prisma.worker.update({
      where: { id },
      data: { failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0, pinDigits, lastLoginAt: new Date() },
    });
  }

  /** A good sign-in with an SMS code: remember when. PIN tries and locks stay as they are. */
  recordCodeLogin(id: string) {
    return this.prisma.worker.update({ where: { id }, data: { lastLoginAt: new Date() } });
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

  /** An active farm by its short name, or null (workers of open farms sign in without a code). */
  findActiveFarmBySlug(slug: string) {
    return this.prisma.farm.findFirst({ where: { slug, isActive: true } });
  }
}
