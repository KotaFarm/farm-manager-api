import { Injectable } from '@nestjs/common';
import { AuthRepository } from './auth.repository';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';

/** All business logic for the auth feature lives here. */
@Injectable()
export class AuthService {
  constructor(private readonly repo: AuthRepository) {}

  /** Ensure a profile exists, then record this login (summary + event). */
  async recordLogin(user: AuthUser, userAgent?: string): Promise<void> {
    await this.repo.upsertProfile(user.id, user.email);
    await this.repo.recordLogin(user.id, user.email, userAgent);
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
