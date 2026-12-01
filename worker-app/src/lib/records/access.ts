import { farmCan, roleOf } from '../permissions';
import type { MemberFarm } from '../types';

/**
 * What the signed-in person may do on the Sales, Plantings and Trees
 * screens, from their farm permissions. The one place these screens ask;
 * the API checks the same permissions again on every request.
 */
export type RecordsAccess = {
  /** Add, fix and delete sales and customers. */
  sales: boolean;
  /** Add plantings. */
  plantings: boolean;
  /** Fix, finish or delete any planting. */
  fixEntries: boolean;
  /** Tag trees, change their details or health, add tree checks. */
  trees: boolean;
};

export function recordsAccess(farm: MemberFarm | null): RecordsAccess {
  return {
    sales: farmCan(farm, 'sales:write'),
    plantings: farmCan(farm, 'plantings:write'),
    fixEntries: farmCan(farm, 'plantings:write'),
    trees: farmCan(farm, 'trees:write'),
  };
}

/** Who sees each screen (and its tile on the owner home): Read is enough to look. */
export const canSeeSales = (farm: MemberFarm | null) => farmCan(farm, 'sales:read');
export const canSeePlantings = (farm: MemberFarm | null) => farmCan(farm, 'plantings:read');
export const canSeeTrees = (farm: MemberFarm | null) => farmCan(farm, 'trees:read');

/** The amber label in the header: which mode the signed-in person is in. */
export function modeBadge(role: string | null | undefined): string {
  return roleOf(role ?? '') === 'admin' ? 'Owner' : 'Manager';
}
