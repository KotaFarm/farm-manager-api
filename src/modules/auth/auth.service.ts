import { BadGatewayException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { OWNER } from '../../common/auth/permissions';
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
    // The Google name goes on the profile, so reports and lists show it instead of the email.
    await this.repo.upsertProfile(user.id, user.email, user.name);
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
      // Used up: an invite left behind kept the email "invited to another
      // farm", so no other farm could ever add this person.
      await this.repo.deleteInvite(invite.id);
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

  /**
   * Delete the signed-in person's account (app stores require this in the
   * app). Refused while they are the only Owner of a farm. Their sign-in
   * (Supabase user) is deleted last, so a failure there can be retried.
   */
  async deleteAccount(user: AuthUser): Promise<void> {
    const owned = await this.repo.soleOwnedFarms(user.id, [OWNER, 'admin']);
    const alone = owned.filter((m) => m.farm.memberships.length === 0).map((m) => m.farm.name);
    if (alone.length) {
      throw new ConflictException(
        `You are the only Owner of ${alone.join(', ')}. Make someone else an Owner first (Team → People), or write to us to close the farm.`,
      );
    }
    await this.repo.deleteAccount(user.id, user.email);
    await deleteSignIn(user.id);
  }
}

/** Delete the Supabase sign-in user (service-role key, server only). */
async function deleteSignIn(userId: string): Promise<void> {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!base || !key) return; // local dev without Supabase: nothing to delete
  let res: Response;
  try {
    res = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
  } catch {
    throw new BadGatewayException('Could not reach the sign-in service. Try again.');
  }
  // 404: already gone.
  if (!res.ok && res.status !== 404) throw new BadGatewayException('The sign-in service refused. Try again.');
}
