import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import {
  AREAS,
  PERMISSIONS,
  PRESETS,
  expandPermissions,
  memberPermissions,
  memberRole,
  normalizePermissions,
} from '../../common/auth/permissions';
import { PeopleRepository, type JsonList } from './people.repository';
import type { InviteDto, SetAccessDto } from './dto/people.dto';

/**
 * Who can sign in to a farm with Google, and what each person may do.
 * People with team:write invite people and pick a role (Owner, Manager,
 * Viewer) or Custom (None / Read / Write per area). You may change your
 * own access, but not drop your own team:write or remove yourself, so a
 * farm can't lock itself out.
 */
@Injectable()
export class PeopleService {
  constructor(private readonly repo: PeopleRepository) {}

  /** Members, invites not yet used, and the areas with each role's preset. */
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
        permissions: memberPermissions(m.role, m.permissions),
        usesPreset: m.permissions === null,
        isYou: isYou(ctx, m.userId),
      })),
      invites: invites
        .filter((i) => !memberEmails.has(i.email.toLowerCase()))
        .map((i) => ({
          id: i.id,
          email: i.email,
          role: memberRole(i.role),
          permissions: memberPermissions(i.role, i.permissions),
          usesPreset: i.permissions === null,
        })),
      allPermissions: PERMISSIONS,
      areas: AREAS,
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
    return this.repo.upsertInvite(ctx.farmId, existing?.email ?? email, memberRole(dto.role), stored(dto));
  }

  async updateInvite(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    return this.repo.updateInvite(invite.id, memberRole(dto.role), stored(dto));
  }

  async removeInvite(ctx: FarmContext, id: string): Promise<void> {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    await this.repo.deleteInvite(invite.id);
  }

  async updateMember(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const member = await this.findMember(ctx, id);
    const permissions = stored(dto);
    const after = expandPermissions(memberPermissions(dto.role, dto.permissions));
    if (isYou(ctx, member.userId) && !after.includes('team:write')) {
      throw new ForbiddenException("You can't take away your own right to change the team. Ask another Owner.");
    }
    return this.repo.updateMember(member.id, memberRole(dto.role), permissions);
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

/** Custom list to save, or NULL to follow the role's preset. */
function stored(dto: SetAccessDto): JsonList {
  return dto.permissions ? normalizePermissions(dto.permissions) : Prisma.DbNull;
}
