import { Injectable } from '@nestjs/common';
import { FarmsRepository } from './farms.repository';

@Injectable()
export class FarmsService {
  constructor(private readonly farms: FarmsRepository) {}

  /**
   * Resolve the farm a user belongs to. Single-tenant today (one membership),
   * but multi-tenant ready: every farm-scoped query will filter by this id.
   */
  getPrimaryFarm(userId: string) {
    return this.farms.findMembershipByUser(userId);
  }
}
