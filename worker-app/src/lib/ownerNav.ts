import type { IconName } from '../components/ui';
import { canSeeFarmCode, farmCan } from './permissions';
import { canSeePlantings, canSeeSales, canSeeTrees, recordsAccess } from './records/access';
import type { MemberFarm } from './types';

/**
 * Where an Owner, Manager, Admin or Viewer can go. The layout follows one
 * rule: what changes every day or season (work, harvests, sales, photos,
 * tree checks, plantings) is up front and one tap away; setup data that
 * rarely changes (crops, customers, workers, people) is tucked under More.
 * Plantings moved from Farm setup to the Field tab (Gagan, Dec 2026: they
 * change with every season).
 *
 * Bottom tabs: Today · Harvest · Sales · Field · More. An Admin (office:
 * workers and hours only) gets Workers · Hours · More instead. Everything
 * here follows the person's abilities (farmCan); the API checks them again
 * on every request.
 */

/** Tab keys. The More tab's key is 'menu' (its icon), so no new icon name is added to the font. */
export type OwnerTab = 'today' | 'harvest' | 'sales' | 'field' | 'workers' | 'hours' | 'menu';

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
    // Work first: the Field tab opens on the day's work (Gagan, Dec 2026: "I see harvest, sales, why not see work").
    farmCan(farm, 'field:read') ? { key: 'work', label: 'Work', icon: 'clock-outline', path: '/work' } : null,
    farmCan(farm, 'field:read') ? { key: 'photos', label: 'Photos', icon: 'image', path: '/photos' } : null,
    canSeeTrees(farm) ? { key: 'trees', label: 'Trees', icon: 'pine-tree', path: '/trees' } : null,
    canSeePlantings(farm) ? { key: 'plantings', label: 'Plantings', icon: 'sprout', path: '/plantings' } : null,
  ]);
}

/** More → Farm setup: the farm's master data, which rarely changes. */
export function setupSections(farm: MemberFarm | null): NavLink[] {
  const owner = farmCan(farm, 'setup:write');
  return links([
    owner ? { key: 'farm-profile', label: 'Farm profile', icon: 'home-variant', path: '/farm-profile', note: 'Name, area and where the farm is' } : null,
    owner ? { key: 'zones', label: 'Zones', icon: 'shovel', path: '/fields', note: 'Areas of the farm: Native forest, Food forest…' } : null,
    owner ? { key: 'infrastructure', label: 'Infrastructure', icon: 'wrench', path: '/infrastructure', note: 'Tubewells, tanks, drip lines, shade nets…' } : null,
    owner ? { key: 'documents', label: 'Documents', icon: 'folder', path: '/documents', note: 'Land records, leases, certificates' } : null,
    owner ? { key: 'work-types', label: 'Work types', icon: 'hammer', path: '/work-types', note: 'Kinds of work workers log' } : null,
    farmCan(farm, 'field:read') ? { key: 'crops', label: 'Crops', icon: 'sprout', path: '/crops', note: farmCan(farm, 'field:write') ? 'Add, rename or remove crops' : 'Crops and their notes' } : null,
    canSeeSales(farm) ? { key: 'customers', label: 'Customers', icon: 'account-group', path: '/customers', note: 'Buyers, phone numbers, regulars' } : null,
    recordsAccess(farm).trees ? { key: 'tag-tree', label: 'Tag a new tree', icon: 'pine-tree', path: '/trees?add=1', note: 'Give a new tree its tag' } : null,
  ]);
}

/** More → Team: who works on and who manages the farm. */
export function teamSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'team:read') ? { key: 'workers', label: 'Workers', icon: 'account-group', path: '/workers', note: farmCan(farm, 'team:write') ? 'Farm code, add workers, reset PINs' : canSeeFarmCode(farm) ? 'Who works here and the farm code' : 'Who works here' } : null,
    farmCan(farm, 'setup:write') ? { key: 'people', label: 'People & roles', icon: 'account-key', path: '/people', note: 'Invite Managers, Admins and Viewers' } : null,
  ]);
}

/** More → Reports. */
export function reportSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:write') ? { key: 'farm-review', label: 'Farm review', icon: 'check-circle-outline', path: '/farm-review', note: 'Monthly: how the farm is doing, crop by crop' } : null,
    farmCan(farm, 'field:read') ? { key: 'farm-health', label: 'Farm health', icon: 'sprout', path: '/farm-health', note: 'Weekly report from the farm photos' } : null,
    farmCan(farm, 'hours:read') ? { key: 'reports', label: 'Hours', icon: 'clock-outline', path: '/reports', note: 'Labour hours by worker, work and field' } : null,
  ]);
}

type Tab = NavLink & { key: OwnerTab };
const MORE: Tab = { key: 'menu', label: 'More', icon: 'menu', path: '/more' };

/** The bottom tabs this person gets. */
export function ownerTabs(farm: MemberFarm | null): Tab[] {
  const field = fieldSections(farm);
  // An office Admin sees no field or sales: their daily screens are Workers and Hours.
  if (farm && !farmCan(farm, 'field:read') && !canSeeSales(farm)) {
    return [
      { key: 'workers', label: 'Workers', icon: 'account-group', path: '/workers' },
      { key: 'hours', label: 'Hours', icon: 'clock-outline', path: '/reports' },
      MORE,
    ];
  }
  return links([
    { key: 'today', label: 'Today', icon: 'home-variant', path: '/owner' },
    farmCan(farm, 'field:read') ? { key: 'harvest', label: 'Harvest', icon: 'basket', path: '/harvests' } : null,
    canSeeSales(farm) ? { key: 'sales', label: 'Sales', icon: 'cash-multiple', path: '/sales' } : null,
    field.length ? { key: 'field', label: 'Field', icon: 'image', path: field[0].path } : null,
    MORE,
  ]) as Tab[];
}

/** A screen that is a bottom tab for this person (Workers, Hours for an Admin) lights that tab; otherwise it sits under More. */
export function tabFor(farm: MemberFarm | null, key: OwnerTab): OwnerTab {
  return ownerTabs(farm).some((t) => t.key === key) ? key : 'menu';
}

/** More's groups, leaving out what is already a bottom tab. */
export function moreGroups(farm: MemberFarm | null): { key: string; title: string; links: NavLink[] }[] {
  const tabPaths = new Set(ownerTabs(farm).map((t) => t.path));
  return [
    { key: 'reports', title: 'Reports', links: reportSections(farm) },
    { key: 'setup', title: 'Farm setup', links: setupSections(farm) },
    { key: 'team', title: 'Team', links: teamSections(farm) },
  ]
    .map((g) => ({ ...g, links: g.links.filter((l) => !tabPaths.has(l.path)) }))
    .filter((g) => g.links.length);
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
    can.plantings ? { key: 'planting', label: 'Planting', icon: 'sprout', path: '/plantings?add=1' } : null,
  ]);
}

/**
 * Screens reached from the bottom tabs or the Field section tabs. Switching
 * between them is instant (no slide): a slide on every tab tap was too much
 * on the eyes. Screens opened on top (forms, More's pages) keep the normal
 * transition.
 */
// One string, not a list of quoted names: the icon-font check reads every quoted word (more is an icon name).
export const TAB_SCREENS: ReadonlySet<string> = new Set('owner harvests sales work photos trees plantings more workers reports'.split(' '));
