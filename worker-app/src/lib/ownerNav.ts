import type { IconName } from '../components/ui';
import { farmCan } from './permissions';
import { canSeePlantings, canSeeSales, canSeeTrees, recordsAccess } from './records/access';
import type { MemberFarm } from './types';

/**
 * Where an Owner, Manager or Viewer can go: four bottom tabs, and the screens
 * inside Field and Team. Everything here follows the person's farm
 * permissions (farmCan); the API checks them again on every request.
 */

export type OwnerTab = 'today' | 'field' | 'sales' | 'team';

export interface NavLink {
  key: string;
  label: string;
  icon: IconName;
  path: string;
}

/** Screens under the Field tab, in order. */
export function fieldSections(farm: MemberFarm | null): NavLink[] {
  return [
    farmCan(farm, 'field:read') ? { key: 'photos', label: 'Photos', icon: 'image', path: '/photos' } : null,
    farmCan(farm, 'field:read') ? { key: 'harvests', label: 'Harvests', icon: 'basket', path: '/harvests' } : null,
    canSeePlantings(farm) ? { key: 'plantings', label: 'Plantings', icon: 'sprout', path: '/plantings' } : null,
    canSeeTrees(farm) ? { key: 'trees', label: 'Trees', icon: 'pine-tree', path: '/trees' } : null,
  ].filter((x): x is NavLink => x !== null);
}

/** Screens under the Team tab, in order. The Team tab itself (/team) is always there: it holds Sign out. */
export function teamSections(farm: MemberFarm | null): NavLink[] {
  return [
    farmCan(farm, 'team:read') ? { key: 'workers', label: 'Workers', icon: 'account-group', path: '/workers' } : null,
    farmCan(farm, 'field:read') ? { key: 'reports', label: 'Hours', icon: 'clock-outline', path: '/reports' } : null,
    farmCan(farm, 'team:read') ? { key: 'people', label: 'People', icon: 'account-key', path: '/people' } : null,
    farmCan(farm, 'field:read') ? { key: 'crops', label: 'Crops', icon: 'sprout', path: '/crops' } : null,
  ].filter((x): x is NavLink => x !== null);
}

/** The bottom tabs this person gets. */
export function ownerTabs(farm: MemberFarm | null): (NavLink & { key: OwnerTab })[] {
  const field = fieldSections(farm);
  return [
    { key: 'today' as const, label: 'Today', icon: 'home-variant' as IconName, path: '/owner' },
    field.length ? { key: 'field' as const, label: 'Field', icon: 'sprout' as IconName, path: field[0].path } : null,
    canSeeSales(farm) ? { key: 'sales' as const, label: 'Sales', icon: 'cash-multiple' as IconName, path: '/sales' } : null,
    { key: 'team' as const, label: 'Team', icon: 'account-group' as IconName, path: '/team' },
  ].filter((x): x is NavLink & { key: OwnerTab } => x !== null);
}

/** What the "+ Add" button offers: only things this person may add. */
export function addActions(farm: MemberFarm | null): NavLink[] {
  const can = recordsAccess(farm);
  return [
    can.sales ? { key: 'sale', label: 'New sale', icon: 'cash-plus', path: '/sales?add=1' } : null,
    farmCan(farm, 'field:write') ? { key: 'work', label: 'Work', icon: 'sprout', path: '/owner-add-work' } : null,
    farmCan(farm, 'field:write') ? { key: 'harvest', label: 'Harvest', icon: 'basket-plus', path: '/owner-add-harvest' } : null,
    can.plantings ? { key: 'planting', label: 'Planting', icon: 'sprout', path: '/plantings?add=1' } : null,
    can.trees ? { key: 'tree', label: 'Tag a tree', icon: 'pine-tree', path: '/trees?add=1' } : null,
  ].filter((x): x is NavLink => x !== null);
}
