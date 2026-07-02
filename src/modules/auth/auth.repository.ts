import { Injectable } from '@nestjs/common';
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
}
