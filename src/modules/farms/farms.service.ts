import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { coded } from '../../common/http/api-error';
import { FarmsRepository } from './farms.repository';

@Injectable()
export class FarmsService {
  constructor(private readonly farms: FarmsRepository) {}

  /** All farms the user is a member of (for the app's farm switcher). */
  listMyFarms(userId: string) {
    return this.farms.listMembershipsByUser(userId);
  }

  /**
   * Resolve which farm a request is for.
   * - If the client sent X-Farm-Id, the user must be a member of that farm.
   * - Otherwise the user's only farm. Someone in several farms must say
   *   which (400 PICK_FARM): guessing could save a record in the wrong farm.
   * Every farm-scoped endpoint goes through this, so each record always
   * lands in exactly one farm, chosen at the root level by the client.
   */
  async resolveFarmForUser(userId: string, requestedFarmId?: string) {
    if (requestedFarmId) {
      const membership = await this.farms.findMembership(userId, requestedFarmId);
      if (!membership) {
        throw coded(ForbiddenException, 'NOT_FARM_MEMBER', 'You are not a member of the requested farm');
      }
      return membership;
    }
    const memberships = await this.farms.firstMemberships(userId, 2);
    if (memberships.length === 0) throw coded(ForbiddenException, 'NO_FARM', 'User has no farm membership');
    if (memberships.length > 1) {
      throw coded(BadRequestException, 'PICK_FARM', 'You are in more than one farm. Choose a farm and try again.');
    }
    return memberships[0];
  }

}
