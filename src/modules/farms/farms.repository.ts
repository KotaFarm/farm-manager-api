import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FarmsRepository {
  constructor(private readonly prisma: PrismaService) {}

  // All lookups exclude inactive farms — a disabled farm disappears
  // from the switcher, request resolution, and the public feed alike.

  listMembershipsByUser(userId: string) {
    return this.prisma.farmMembership.findMany({
      where: { userId, farm: { isActive: true } },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
    });
  }

  /** Up to `take` memberships, enough to tell "one farm" from "several". */
  firstMemberships(userId: string, take: number) {
    return this.prisma.farmMembership.findMany({
      where: { userId, farm: { isActive: true } },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
      take,
    });
  }

  findMembership(userId: string, farmId: string) {
    return this.prisma.farmMembership.findFirst({
      where: { userId, farmId, farm: { isActive: true } },
      include: { farm: true },
    });
  }

}
