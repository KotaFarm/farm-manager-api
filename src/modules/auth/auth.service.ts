import { ForbiddenException, Injectable } from '@nestjs/common';
import { AuthRepository } from './auth.repository';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';

/** All business logic for the auth feature lives here. */
@Injectable()
export class AuthService {
  constructor(private readonly repo: AuthRepository) {}

  /**
   * Ensure a profile exists, activate any pending invite, then record
   * this login (summary + event).
   *
   * Invite flow: users can't be pre-linked to farms because Supabase
   * assigns their id at first login. So their (Google-verified) email must
   * be on the invite allowlist; the invite names the farm, role and
   * permissions, and becomes a membership of that farm only. An existing
   * membership is never overwritten (an Owner may have changed it since).
   * Old invites with no farm (from before invites named one) join the first
   * farm only: they were all made for it, and joining every farm would let
   * them into other farms that use this app.
   * Unknown emails with no membership are rejected with 403.
   */
  async recordLogin(user: AuthUser, userAgent?: string): Promise<void> {
    await this.repo.upsertProfile(user.id, user.email);
    await this.activateInviteIfNeeded(user);
    await this.repo.recordLogin(user.id, user.email, userAgent);
  }

  private async activateInviteIfNeeded(user: AuthUser): Promise<void> {
    const [existing, invite] = await Promise.all([
      this.repo.countMemberships(user.id),
      user.email ? this.repo.findInviteByEmail(user.email) : null,
    ]);
    if (!invite) {
      if (existing > 0) return; // already a member — nothing to do
      throw new ForbiddenException(
        'This Google account is not invited to any farm. Ask the admin to add you.',
      );
    }
    if (invite.farmId) {
      await this.repo.createMembership(user.id, invite.farmId, invite.role, invite.permissions);
      return;
    }
    if (existing > 0) return;
    const farm = await this.repo.firstFarm();
    if (farm) await this.repo.createMembership(user.id, farm.id, invite.role);
  }

  /** Current profile + recent login history, for the account page. */
  async getMe(user: AuthUser) {
    await this.repo.upsertProfile(user.id, user.email);
    const [profile, recentLogins] = await Promise.all([
      this.repo.getProfile(user.id),
      this.repo.recentLogins(user.id),
    ]);
    return { profile, recentLogins };
  }
}
