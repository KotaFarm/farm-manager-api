import { ForbiddenException, Injectable } from '@nestjs/common';
import { FarmsRepository } from './farms.repository';

@Injectable()
export class FarmsService {
  constructor(private readonly farms: FarmsRepository) {}

  /**
   * The user's first membership. Fallback when the client does not
   * specify a farm (no X-Farm-Id header).
   */
  getPrimaryFarm(userId: string) {
    return this.farms.findMembershipByUser(userId);
  }

  /** All farms the user is a member of (for the app's farm switcher). */
  listMyFarms(userId: string) {
    return this.farms.listMembershipsByUser(userId);
  }

  /**
   * Resolve which farm a request is for.
   * - If the client sent X-Farm-Id, the user must be a member of that farm.
   * - Otherwise fall back to the user's primary membership.
   * Every farm-scoped endpoint goes through this, so each record always
   * lands in exactly one farm, chosen at the root level by the client.
   */
  async resolveFarmForUser(userId: string, requestedFarmId?: string) {
    if (requestedFarmId) {
      const membership = await this.farms.findMembership(userId, requestedFarmId);
      if (!membership) {
        throw new ForbiddenException('You are not a member of the requested farm');
      }
      return membership;
    }
    const membership = await this.farms.findMembershipByUser(userId);
    if (!membership) throw new ForbiddenException('User has no farm membership');
    return membership;
  }

  findBySlug(slug: string) {
    return this.farms.findBySlug(slug);
  }
}
