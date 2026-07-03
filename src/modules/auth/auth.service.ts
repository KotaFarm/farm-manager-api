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
   * assigns their id at first login. So if the user has no membership
   * yet, their (Google-verified) email must be on the invite allowlist —
   * membership is then created in every farm with the invited role.
   * Unknown emails are rejected with 403.
   */
  async recordLogin(user: AuthUser, userAgent?: string): Promise<void> {
    await this.repo.upsertProfile(user.id, user.email);
    await this.activateInviteIfNeeded(user);
    await this.repo.recordLogin(user.id, user.email, userAgent);
  }

  private async activateInviteIfNeeded(user: AuthUser): Promise<void> {
    const existing = await this.repo.countMemberships(user.id);
    if (existing > 0) return; // already a member — nothing to do

    const invite = user.email ? await this.repo.findInviteByEmail(user.email) : null;
    if (!invite) {
      throw new ForbiddenException(
        'This Google account is not invited to any farm. Ask the admin to add you.',
      );
    }

    const farms = await this.repo.listAllFarms();
    for (const farm of farms) {
      await this.repo.createMembership(user.id, farm.id, invite.role);
    }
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
