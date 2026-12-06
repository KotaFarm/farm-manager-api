import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** A JSON column value: the list, or Prisma.DbNull to store NULL (use the preset). */
export type JsonList = Prisma.InputJsonValue | Prisma.NullTypes.DbNull;
import { PrismaService } from '../../prisma/prisma.service';

/** Members (Google sign-in) and pending invites of a farm. Data access only. */
@Injectable()
export class PeopleRepository {
  constructor(private readonly prisma: PrismaService) {}

  listMembers(farmId: string) {
    return this.prisma.farmMembership.findMany({
      where: { farmId },
      include: { user: { select: { email: true, fullName: true, lastLoginAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  listInvites(farmId: string) {
    return this.prisma.userInvite.findMany({ where: { farmId }, orderBy: { createdAt: 'asc' } });
  }

  findMember(farmId: string, id: bigint) {
    return this.prisma.farmMembership.findFirst({
      where: { farmId, id },
      include: { user: { select: { email: true, fullName: true } } },
    });
  }

  updateMember(id: bigint, role: string, permissions: JsonList) {
    return this.prisma.farmMembership.update({ where: { id }, data: { role, permissions } });
  }

  /**
   * Remove a membership and the invites that would bring it back: this
   * farm's invite for their email, and an old invite with no farm (those
   * join every farm). Signing in turns an invite into a membership, so
   * leaving one behind would let a removed person straight back in.
   */
  deleteMember(id: bigint, farmId: string, email: string | null) {
    return this.prisma.$transaction([
      ...(email
        ? [
            this.prisma.userInvite.deleteMany({
              where: {
                email: { equals: email, mode: 'insensitive' },
                OR: [{ farmId }, { farmId: null }],
              },
            }),
          ]
        : []),
      this.prisma.farmMembership.delete({ where: { id } }),
    ]);
  }

  findInviteByEmail(email: string) {
    return this.prisma.userInvite.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  }

  findInvite(farmId: string, id: bigint) {
    return this.prisma.userInvite.findFirst({ where: { farmId, id } });
  }

  upsertInvite(farmId: string, email: string, role: string, permissions: JsonList) {
    return this.prisma.userInvite.upsert({
      where: { email },
      update: { farmId, role, permissions },
      create: { farmId, email, role, permissions },
    });
  }

  updateInvite(id: bigint, role: string, permissions: JsonList) {
    return this.prisma.userInvite.update({ where: { id }, data: { role, permissions } });
  }

  deleteInvite(id: bigint) {
    return this.prisma.userInvite.delete({ where: { id } });
  }

  /**
   * Make a known Google account (a former worker's) a member now, like their
   * next sign-in would: the profile if missing, the membership with this
   * role, and their invite, used up, deleted. One transaction.
   */
  async addMember(farmId: string, userId: string, email: string, role: string) {
    const [, member] = await this.prisma.$transaction([
      this.prisma.profile.upsert({ where: { id: userId }, create: { id: userId, email }, update: {} }),
      this.prisma.farmMembership.upsert({
        where: { userId_farmId: { userId, farmId } },
        create: { userId, farmId, role },
        update: { role, permissions: Prisma.DbNull },
      }),
      this.prisma.userInvite.deleteMany({ where: { email: { equals: email, mode: 'insensitive' } } }),
    ]);
    return member;
  }
}
