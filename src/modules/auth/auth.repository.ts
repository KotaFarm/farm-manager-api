import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Data access only — no business rules live here. */
@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `fullName` (the Google account's name) is only written when known, so a missing one never clears it. */
  upsertProfile(id: string, email?: string, fullName?: string) {
    return this.prisma.profile.upsert({
      where: { id },
      update: fullName ? { email, fullName } : { email },
      create: { id, email, fullName },
    });
  }

  recordLogin(id: string, email: string | undefined, userAgent?: string) {
    return this.prisma.$transaction([
      this.prisma.profile.update({
        where: { id },
        data: { lastLoginAt: new Date(), loginCount: { increment: 1 }, email },
      }),
      this.prisma.loginEvent.create({ data: { userId: id, email, userAgent } }),
    ]);
  }

  getProfile(id: string) {
    return this.prisma.profile.findUnique({ where: { id } });
  }

  recentLogins(id: string, take = 10) {
    return this.prisma.loginEvent.findMany({
      where: { userId: id },
      orderBy: { loggedInAt: 'desc' },
      take,
    });
  }

  findInviteByEmail(email: string) {
    return this.prisma.userInvite.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
  }

  /** An invite that has become a membership. Already gone (two sign-ins at once) is fine. */
  deleteInvite(id: bigint) {
    return this.prisma.userInvite.deleteMany({ where: { id } });
  }

  countMemberships(userId: string) {
    return this.prisma.farmMembership.count({ where: { userId } });
  }

  /** The first farm made (Kovana): where old invites with no farm belong. */
  firstFarm() {
    return this.prisma.farm.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  }

  /** Adds the membership if it doesn't exist yet; an existing one is left as it is. */
  createMembership(userId: string, farmId: string, role: string, permissions?: Prisma.JsonValue) {
    return this.prisma.farmMembership.upsert({
      where: { userId_farmId: { userId, farmId } },
      update: {},
      create: { userId, farmId, role, permissions: permissions ?? undefined },
    });
  }

  /**
   * Farms where this person is an Owner and nobody else is: deleting their
   * account would leave the farm with no one who can manage it.
   */
  soleOwnedFarms(userId: string, ownerRoles: readonly string[]) {
    return this.prisma.farmMembership.findMany({
      where: { userId, role: { in: [...ownerRoles] } },
      select: {
        farm: {
          select: {
            name: true,
            memberships: { where: { role: { in: [...ownerRoles] }, userId: { not: userId } }, select: { userId: true }, take: 1 },
          },
        },
      },
    });
  }

  /**
   * Remove a person: their invite (or their next sign-in would re-add them),
   * any worker's Google link to them, and their profile. Memberships and
   * login history go with the profile; entries they made stay with the farm
   * with "entered by" cleared. Safe to run twice.
   */
  deleteAccount(userId: string, email: string | undefined) {
    return this.prisma.$transaction([
      ...(email ? [this.prisma.userInvite.deleteMany({ where: { email: { equals: email, mode: 'insensitive' } } })] : []),
      this.prisma.worker.updateMany({ where: { authUserId: userId }, data: { authUserId: null } }),
      this.prisma.profile.deleteMany({ where: { id: userId } }),
    ]);
  }
}
