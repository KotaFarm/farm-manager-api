import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FarmsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findMembershipByUser(userId: string) {
    return this.prisma.farmMembership.findFirst({
      where: { userId },
      include: { farm: true },
    });
  }

  findBySlug(slug: string) {
    return this.prisma.farm.findUnique({ where: { slug } });
  }
}
