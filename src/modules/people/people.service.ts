import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import {
  AREAS,
  PERMISSIONS,
  PRESETS,
  READ_ONLY_AREAS,
  READ_ONLY_EVERYTHING,
  expandPermissions,
  memberPermissions,
  memberRole,
  normalizePermissions,
} from '../../common/auth/permissions';
import { PeopleRepository, type JsonList } from './people.repository';
import type { InviteDto, SetAccessDto } from './dto/people.dto';

/**
 * Who can sign in to a farm with Google, and what each person may do.
 * Admins (people:write) invite people, pick a starting role and set
 * None / Read / Write per area. You may change your own access (the owner
 * gives themselves Write everywhere to be Admin and Manager at once), but
 * not drop your own people:write or remove yourself, so a farm can't lock
 * itself out.
 */
@Injectable()
export class PeopleService {
  constructor(private readonly repo: PeopleRepository) {}

  /** Members, invites not yet used, and the tick-box list with each role's preset. */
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
      readOnlyAreas: READ_ONLY_AREAS,
      presets: { ...PRESETS, readOnly: READ_ONLY_EVERYTHING },
    };
  }

  /** Invite a Google email to this farm (or change a pending invite to it). */
  async invite(ctx: FarmContext, dto: InviteDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.repo.findInviteByEmail(email);
    if (existing && existing.farmId !== ctx.farmId) {
      throw new ConflictException('This email is already invited to another farm');
    }
    return this.repo.upsertInvite(ctx.farmId, existing?.email ?? email, dto.role, stored(dto));
  }

  async updateInvite(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    return this.repo.updateInvite(invite.id, dto.role, stored(dto));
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
    if (isYou(ctx, member.userId) && !after.includes('people:write')) {
      throw new ForbiddenException("You can't take away your own right to manage people. Ask another Admin.");
    }
    return this.repo.updateMember(member.id, dto.role, permissions);
  }

  /** Remove someone's access to this farm. Their past entries stay. */
  async removeMember(ctx: FarmContext, id: string): Promise<void> {
    const member = await this.findMember(ctx, id);
    if (isYou(ctx, member.userId)) throw new ForbiddenException("You can't remove yourself. Ask another Admin.");
    await this.repo.deleteMember(member.id);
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

/** Ticked list to save, or NULL to follow the role's preset. */
function stored(dto: SetAccessDto): JsonList {
  return dto.permissions ? normalizePermissions(dto.permissions) : Prisma.DbNull;
}
