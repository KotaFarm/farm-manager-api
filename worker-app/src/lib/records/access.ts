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
  /** Add plantings and tree checks. */
  plantings: boolean;
  /** Fix, finish or delete any planting. */
  fixEntries: boolean;
  /** Tag trees and change their details or health. */
  trees: boolean;
};

export function recordsAccess(farm: MemberFarm | null): RecordsAccess {
  return {
    sales: farmCan(farm, 'sales'),
    plantings: farmCan(farm, 'plantings'),
    fixEntries: farmCan(farm, 'entries.edit'),
    trees: farmCan(farm, 'setup.manage'),
  };
}

/** Who sees each screen (and its tile on the owner home). Reports lets you look without changing anything. */
export const canSeeSales = (farm: MemberFarm | null) => farmCan(farm, 'sales') || farmCan(farm, 'reports');
export const canSeePlantings = (farm: MemberFarm | null) => farmCan(farm, 'plantings') || farmCan(farm, 'reports');
export const canSeeTrees = (farm: MemberFarm | null) => canSeePlantings(farm) || farmCan(farm, 'setup.manage');

/** The amber label in the header: which mode the signed-in person is in. */
export function modeBadge(role: string | null | undefined): string {
  return roleOf(role ?? '') === 'admin' ? 'Owner mode · मालिक' : 'Manager mode · मैनेजर';
}
