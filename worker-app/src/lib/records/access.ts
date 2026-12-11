import { ROLE_LABELS, farmCan, roleOf } from '../permissions';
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
  /** See, add, fix and delete farm expenses (Owners and Managers). */
  expenses: boolean;
};

export function recordsAccess(farm: MemberFarm | null): RecordsAccess {
  return {
    sales: farmCan(farm, 'sales:write'),
    plantings: farmCan(farm, 'field:write'),
    fixEntries: farmCan(farm, 'field:write'),
    trees: farmCan(farm, 'field:write'),
    expenses: canSeeExpenses(farm),
  };
}

/** Who sees each screen (and its tile on the owner home): Read is enough to look. */
export const canSeeSales = (farm: MemberFarm | null) => farmCan(farm, 'sales:read');
export const canSeePlantings = (farm: MemberFarm | null) => farmCan(farm, 'field:read');
export const canSeeTrees = (farm: MemberFarm | null) => farmCan(farm, 'field:read');
/**
 * Expenses are for Owners and Managers only, reading too (Gagan, Dec 2026):
 * the API asks for `sales:write`, so a Viewer (Sales read) never sees them.
 */
export const canSeeExpenses = (farm: MemberFarm | null) => farmCan(farm, 'sales:write');

/**
 * The amber label in the header: the role, for everyone but an Owner (Gagan,
 * Dec 2026: the chip on every screen was clutter for the person who owns
 * the farm). Managers, Admins and Viewers keep it, and so does "View as",
 * which swaps the role in. An Owner sees their role on More, under their name.
 */
export function modeBadge(role: string | null | undefined): string | undefined {
  const r = roleOf(role ?? '');
  return r === 'owner' ? undefined : ROLE_LABELS[r].en;
}
