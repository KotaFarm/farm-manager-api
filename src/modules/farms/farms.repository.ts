import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FarmsRepository {
  constructor(private readonly prisma: PrismaService) {}

  // All lookups exclude inactive farms — a disabled farm disappears
  // from the switcher, request resolution, and the public feed alike.

  findMembershipByUser(userId: string) {
    return this.prisma.farmMembership.findFirst({
      where: { userId, farm: { isActive: true } },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
    });
  }

  listMembershipsByUser(userId: string) {
    return this.prisma.farmMembership.findMany({
      where: { userId, farm: { isActive: true } },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
    });
  }

  findMembership(userId: string, farmId: string) {
    return this.prisma.farmMembership.findFirst({
      where: { userId, farmId, farm: { isActive: true } },
      include: { farm: true },
    });
  }

  findBySlug(slug: string) {
    return this.prisma.farm.findFirst({ where: { slug, isActive: true } });
  }
}
