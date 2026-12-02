import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import { MEMBER_ROLES, OWNER, PRESETS, memberPermissions, memberRole } from '../../common/auth/permissions';
import { PeopleRepository } from './people.repository';
import type { InviteDto, SetAccessDto } from './dto/people.dto';

/**
 * Who can sign in to a farm with Google, and their role. Owners
 * (setup:write) invite people and pick one fixed role: Owner, Manager,
 * Admin (office) or Viewer (common/auth/permissions.ts). You can't change
 * your own role away from Owner or remove yourself, so a farm can't lock
 * itself out.
 */
@Injectable()
export class PeopleService {
  constructor(private readonly repo: PeopleRepository) {}

  /** Members, invites not yet used, and the roles with what each may do. */
  async list(ctx: FarmContext) {
    const [members, invites] = await Promise.all([
      this.repo.listMembers(ctx.farmId),
      this.repo.listInvites(ctx.farmId),
    ]);
    const memberEmails = new Set(members.map((m) => m.user.email?.toLowerCase()));
    return {
      members: members.map((m) => ({
        id: m.id,
        email: m.user.email,
        name: m.user.fullName,
        lastLoginAt: m.user.lastLoginAt,
        role: memberRole(m.role),
        permissions: memberPermissions(m.role),
        isYou: isYou(ctx, m.userId),
      })),
      invites: invites
        .filter((i) => !memberEmails.has(i.email.toLowerCase()))
        .map((i) => ({
          id: i.id,
          email: i.email,
          role: memberRole(i.role),
          permissions: memberPermissions(i.role),
        })),
      roles: MEMBER_ROLES,
      presets: PRESETS,
    };
  }

  /** Invite a Google email to this farm (or change a pending invite to it). */
  async invite(ctx: FarmContext, dto: InviteDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.repo.findInviteByEmail(email);
    if (existing && existing.farmId !== ctx.farmId) {
      throw new ConflictException('This email is already invited to another farm');
    }
    return this.repo.upsertInvite(ctx.farmId, existing?.email ?? email, memberRole(dto.role), Prisma.DbNull);
  }

  async updateInvite(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    return this.repo.updateInvite(invite.id, memberRole(dto.role), Prisma.DbNull);
  }

  async removeInvite(ctx: FarmContext, id: string): Promise<void> {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    await this.repo.deleteInvite(invite.id);
  }

  async updateMember(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const member = await this.findMember(ctx, id);
    if (isYou(ctx, member.userId) && memberRole(dto.role) !== OWNER) {
      throw new ForbiddenException("You can't stop being an Owner yourself. Ask another Owner.");
    }
    return this.repo.updateMember(member.id, memberRole(dto.role), Prisma.DbNull);
  }

  /**
   * Remove someone's access to this farm. Their past entries stay. Their
   * invite goes too, or their next sign-in would make them a member again.
   */
  async removeMember(ctx: FarmContext, id: string): Promise<void> {
    const member = await this.findMember(ctx, id);
    if (isYou(ctx, member.userId)) throw new ForbiddenException("You can't remove yourself. Ask another Owner.");
    await this.repo.deleteMember(member.id, ctx.farmId, member.user?.email ?? null);
  }

  private async findMember(ctx: FarmContext, id: string) {
    const member = await this.repo.findMember(ctx.farmId, BigInt(id));
    if (!member) throw new NotFoundException('Person not found');
    return member;
  }
}

function isYou(ctx: FarmContext, userId: string): boolean {
  return ctx.principal.kind === 'member' && ctx.principal.userId === userId;
}
