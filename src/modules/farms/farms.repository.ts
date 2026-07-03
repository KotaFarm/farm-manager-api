import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FarmsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findMembershipByUser(userId: string) {
    return this.prisma.farmMembership.findFirst({
      where: { userId },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
    });
  }

  listMembershipsByUser(userId: string) {
    return this.prisma.farmMembership.findMany({
      where: { userId },
      include: { farm: true },
      orderBy: { farmId: 'asc' },
    });
  }

  findMembership(userId: string, farmId: string) {
    return this.prisma.farmMembership.findUnique({
      where: { userId_farmId: { userId, farmId } },
      include: { farm: true },
    });
  }

  findBySlug(slug: string) {
    return this.prisma.farm.findUnique({ where: { slug } });
  }
}
