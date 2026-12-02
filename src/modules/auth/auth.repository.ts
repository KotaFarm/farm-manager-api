import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Data access only — no business rules live here. */
@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  upsertProfile(id: string, email?: string) {
    return this.prisma.profile.upsert({
      where: { id },
      update: { email },
      create: { id, email },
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
}
