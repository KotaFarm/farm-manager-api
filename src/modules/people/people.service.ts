import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FarmContext } from '../../common/auth/principal';
import { MEMBER_ROLES, OWNER, PRESETS, memberPermissions, memberRole } from '../../common/auth/permissions';
import { WorkerTokenService } from '../../common/auth/worker-token.service';
import { WorkersService } from '../workers/workers.service';
import { PeopleRepository } from './people.repository';
import { WORKER, type InviteDto, type SetAccessDto, type SetWorkerRoleDto } from './dto/people.dto';

/** A new worker's name when People & roles only knows the email: the part before @. */
function nameFromEmail(email: string): string {
  return email.split('@')[0].slice(0, 60);
}

/**
 * Who can sign in to a farm with Google, and their role. Owners
 * (setup:write) invite people and pick one fixed role: Owner, Manager,
 * Admin (office) or Viewer (common/auth/permissions.ts). You can't change
 * your own role away from Owner or remove yourself, so a farm can't lock
 * itself out.
 *
 * Worker is a role here too, though workers live in their own table: the
 * app signs a Google account in to the owner screens when it is a member,
 * and to the worker screens otherwise. So changing a member or invite to
 * Worker links (or makes) their worker record by Gmail and *then* removes
 * the membership and invite; changing a worker to a member role invites
 * their Gmail and turns the worker off. One Gmail, one role.
 */
@Injectable()
export class PeopleService {
  constructor(
    private readonly repo: PeopleRepository,
    private readonly workers: WorkersService,
    private readonly tokens: WorkerTokenService,
  ) {}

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
    if (dto.role === WORKER) return this.workers.invite(ctx.farmId, { email, name: dto.name?.trim() || nameFromEmail(email) });
    const existing = await this.repo.findInviteByEmail(email);
    if (existing && existing.farmId !== ctx.farmId) {
      throw new ConflictException('This email is already invited to another farm');
    }
    return this.repo.upsertInvite(ctx.farmId, existing?.email ?? email, memberRole(dto.role), Prisma.DbNull);
  }

  async updateInvite(ctx: FarmContext, id: string, dto: SetAccessDto) {
    const invite = await this.repo.findInvite(ctx.farmId, BigInt(id));
    if (!invite) throw new NotFoundException('Invite not found');
    if (dto.role === WORKER) {
      const worker = await this.workers.assignGmail(ctx.farmId, invite.email.toLowerCase(), { name: nameFromEmail(invite.email) });
      await this.repo.deleteInvite(invite.id);
      return worker;
    }
    const userId = await this.workers.linkedAccount(ctx.farmId, invite.email);
    if (userId) return this.repo.addMember(ctx.farmId, userId, invite.email, memberRole(dto.role));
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
    if (dto.role === WORKER) {
      const email = member.user?.email?.toLowerCase();
      if (!email) throw new BadRequestException('This person has no Google email to sign in as a worker with');
      const name = member.user?.fullName?.trim() || nameFromEmail(email);
      // Worker first: if that is refused, they keep their member access.
      const worker = await this.workers.assignGmail(ctx.farmId, email, { name });
      await this.repo.deleteMember(member.id, ctx.farmId, email);
      return worker;
    }
    return this.repo.updateMember(member.id, memberRole(dto.role), Prisma.DbNull);
  }

  /**
   * A worker gets a member role (Owner, Manager…). One who has signed in
   * with Google (linked account) becomes a member at once, so tasks and
   * "View as" find them straight away; otherwise their Gmail is invited
   * with it (a member at their first sign-in). The worker is turned off,
   * which ends their worker logins.
   * Their entries stay. 'worker' changes nothing.
   */
  async setWorkerRole(ctx: FarmContext, workerId: string, dto: SetWorkerRoleDto) {
    const { email, userId } = await this.workers.gmailOf(ctx.farmId, workerId);
    if (dto.role === WORKER) return { role: WORKER };
    const existing = await this.repo.findInviteByEmail(email);
    if (existing && existing.farmId !== ctx.farmId) {
      throw new ConflictException('This email is already invited to another farm');
    }
    // Signed in with Google before: a member now (tasks, View as… see them at
    // once). Otherwise an invite, which their first sign-in turns into one.
    const answer = userId
      ? await this.repo.addMember(ctx.farmId, userId, email, memberRole(dto.role))
      : await this.repo.upsertInvite(ctx.farmId, existing?.email ?? email, memberRole(dto.role), Prisma.DbNull);
    await this.workers.retire(ctx.farmId, workerId);
    return answer;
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

  /**
   * An Owner's "View as" one person (e.g. one Manager, to see their own
   * tasks): a read-only, one-hour login as that member on this farm.
   * FarmAccessGuard lets it look only (403 PREVIEW_ONLY otherwise) and
   * marks its requests `preview`, so nothing is saved or counted; minting
   * it changes nothing about either person. Not yourself (you already see
   * your own view).
   */
  async preview(ctx: FarmContext, id: string) {
    const member = await this.findMember(ctx, id);
    if (isYou(ctx, member.userId)) throw new BadRequestException('That is you. Pick someone else.');
    const { token, expiresAt } = await this.tokens.signMemberPreview({ userId: member.userId, farmId: ctx.farmId });
    const role = memberRole(member.role);
    return {
      token,
      expiresAt,
      member: { id: member.id, name: member.user?.fullName?.trim() || member.user?.email || 'Someone' },
      role,
      permissions: memberPermissions(role),
      preview: true,
    };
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
