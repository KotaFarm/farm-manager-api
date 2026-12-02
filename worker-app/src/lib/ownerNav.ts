import type { IconName } from '../components/ui';
import { farmCan } from './permissions';
import { canSeePlantings, canSeeSales, canSeeTrees, recordsAccess } from './records/access';
import type { MemberFarm } from './types';

/**
 * Where an Owner, Manager or Viewer can go. The layout follows one rule:
 * what changes every day (work, harvests, sales, photos, tree checks) is up
 * front and one tap away; setup data that rarely changes (crops, plantings,
 * customers, workers, people) is tucked under More.
 *
 * Bottom tabs: Today · Harvest · Sales · Field · More. Everything here
 * follows the person's farm permissions (farmCan); the API checks them again
 * on every request.
 */

/** Tab keys. The More tab's key is 'menu' (its icon), so no new icon name is added to the font. */
export type OwnerTab = 'today' | 'harvest' | 'sales' | 'field' | 'menu';

export interface NavLink {
  key: string;
  label: string;
  icon: IconName;
  path: string;
  /** One line under the name on the More screen. */
  note?: string;
}

/** The links a person may open (null = not allowed). */
function links(xs: (NavLink | null)[]): NavLink[] {
  return xs.filter((x): x is NavLink => x !== null);
}

/** Screens under the Field tab (daily field updates), in order. */
export function fieldSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:read') ? { key: 'photos', label: 'Photos', icon: 'image', path: '/photos' } : null,
    canSeeTrees(farm) ? { key: 'trees', label: 'Trees', icon: 'pine-tree', path: '/trees' } : null,
  ]);
}

/** More → Farm setup: the farm's master data, which rarely changes. */
export function setupSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:read') ? { key: 'crops', label: 'Crops', icon: 'sprout', path: '/crops', note: 'Add, rename or remove crops' } : null,
    canSeePlantings(farm) ? { key: 'plantings', label: 'Plantings', icon: 'sprout', path: '/plantings', note: 'What is planted in each field' } : null,
    canSeeSales(farm) ? { key: 'customers', label: 'Customers', icon: 'account-group', path: '/customers', note: 'Buyers, phone numbers, regulars' } : null,
    recordsAccess(farm).trees ? { key: 'tag-tree', label: 'Tag a new tree', icon: 'pine-tree', path: '/trees?add=1', note: 'Give a new tree its tag' } : null,
  ]);
}

/** More → Team: who works on and who manages the farm. */
export function teamSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'team:read') ? { key: 'workers', label: 'Workers', icon: 'account-group', path: '/workers', note: 'Farm code, add workers, reset PINs' } : null,
    farmCan(farm, 'team:read') ? { key: 'people', label: 'People & roles', icon: 'account-key', path: '/people', note: 'Invite Owners, Managers and Viewers' } : null,
  ]);
}

/** More → Reports. */
export function reportSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:read') ? { key: 'reports', label: 'Hours', icon: 'clock-outline', path: '/reports', note: 'Labour hours by worker, work and field' } : null,
  ]);
}

/** The bottom tabs this person gets. */
export function ownerTabs(farm: MemberFarm | null): (NavLink & { key: OwnerTab })[] {
  const field = fieldSections(farm);
  return [
    { key: 'today' as const, label: 'Today', icon: 'home-variant' as IconName, path: '/owner' },
    farmCan(farm, 'field:read') ? { key: 'harvest' as const, label: 'Harvest', icon: 'basket' as IconName, path: '/harvests' } : null,
    canSeeSales(farm) ? { key: 'sales' as const, label: 'Sales', icon: 'cash-multiple' as IconName, path: '/sales' } : null,
    field.length ? { key: 'field' as const, label: 'Field', icon: 'image' as IconName, path: field[0].path } : null,
    { key: 'menu' as const, label: 'More', icon: 'menu' as IconName, path: '/more' },
  ].filter((x): x is NavLink & { key: OwnerTab } => x !== null);
}

/** What the "+ Add" button offers: only the daily things, and only what this person may add. */
export function addActions(farm: MemberFarm | null): NavLink[] {
  const can = recordsAccess(farm);
  const field = farmCan(farm, 'field:write');
  return links([
    field ? { key: 'work', label: 'Work', icon: 'clock-outline', path: '/owner-add-work' } : null,
    field ? { key: 'harvest', label: 'Harvest', icon: 'basket-plus', path: '/owner-add-harvest' } : null,
    can.sales ? { key: 'sale', label: 'Sale', icon: 'cash-plus', path: '/sales?add=1' } : null,
    field ? { key: 'photo', label: 'Photo update', icon: 'camera-plus', path: '/owner-photo-update' } : null,
    can.trees ? { key: 'check', label: 'Tree check', icon: 'pine-tree', path: '/trees?due=1' } : null,
  ]);
}
