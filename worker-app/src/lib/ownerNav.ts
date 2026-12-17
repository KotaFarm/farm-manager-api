import type { IconName } from '../components/ui';
import { canSeeFarmCode, farmCan } from './permissions';
import { canSeeExpenses, canSeePlantings, canSeeSales, canSeeTrees, recordsAccess } from './records/access';
import type { MemberFarm } from './types';

/**
 * Where an Owner, Manager, Admin or Viewer can go. The layout follows one
 * rule: what changes every day or season (work, harvests, sales, photos,
 * tree checks, plantings) is up front and one tap away; setup data that
 * rarely changes (crops, customers, workers, people) is tucked under More.
 * Plantings moved from Farm setup to the Field tab (Gagan, Dec 2026: they
 * change with every season).
 *
 * Bottom tabs: Today · Harvest · Money (Sales | Expenses; "Sales" for
 * someone who can't see expenses) · Field · More. An Admin (office: workers
 * and hours only) gets Workers · Hours · More instead. Everything here
 * follows the person's abilities (farmCan); the API checks them again on
 * every request.
 *
 * Organised so a manager never has to remember where things are (Gagan,
 * Dec 2026: "too many things for a manager… should be easy to find"):
 * everything you ADD is in the one "+ Add" sheet, the same on every tab
 * (`addGroups`); More is only for LOOKING THINGS UP (Reports, Lists) plus
 * the Owner's rarely touched Farm setup.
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

/** More → Lists: the farm's names that entries point at (crops, buyers, workers). */
export function listSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:read') ? { key: 'crops', label: 'Crops', icon: 'sprout', path: '/crops', note: farmCan(farm, 'field:write') ? 'Add, rename or remove crops' : 'Crops and their notes' } : null,
    canSeeSales(farm) ? { key: 'customers', label: 'Buyers', icon: 'account-group', path: '/customers', note: 'Names, phone numbers, regulars' } : null,
    farmCan(farm, 'team:read') ? { key: 'workers', label: 'Workers', icon: 'account-group', path: '/workers', note: farmCan(farm, 'team:write') ? 'Farm code, add workers, reset PINs' : canSeeFarmCode(farm) ? 'Who works here and the farm code' : 'Who works here' } : null,
  ]);
}

/** More → Farm setup (Owners): how the farm is defined and who may use the app. Rarely changed. */
export function setupSections(farm: MemberFarm | null): NavLink[] {
  if (!farmCan(farm, 'setup:write')) return [];
  return [
    { key: 'farm-profile', label: 'Farm profile', icon: 'home-variant', path: '/farm-profile', note: 'Name, area and where the farm is' },
    { key: 'zones', label: 'Zones', icon: 'shovel', path: '/fields', note: 'Areas of the farm: Native forest, Food forest…' },
    { key: 'infrastructure', label: 'Infrastructure', icon: 'wrench', path: '/infrastructure', note: 'Tubewells, tanks, drip lines, shade nets…' },
    { key: 'documents', label: 'Documents', icon: 'folder', path: '/documents', note: 'Land records, leases, certificates' },
    { key: 'work-types', label: 'Work types', icon: 'hammer', path: '/work-types', note: 'Kinds of work workers log' },
    { key: 'people', label: 'People & roles', icon: 'account-key', path: '/people', note: 'Invite Managers, Admins and Viewers' },
  ];
}

/** More → Reports. */
export function reportSections(farm: MemberFarm | null): NavLink[] {
  return links([
    farmCan(farm, 'field:write') ? { key: 'farm-review', label: 'Farm review', icon: 'check-circle-outline', path: '/farm-review', note: 'Monthly: how the farm is doing, crop by crop' } : null,
    farmCan(farm, 'field:read') ? { key: 'harvest-months', label: 'Best months', icon: 'calendar', path: '/harvest-months', note: 'Which months each crop gives the most' } : null,
    farmCan(farm, 'sales:read') ? { key: 'sale-prices', label: 'Crop prices', icon: 'calendar', path: '/sale-prices', note: 'Price per kg each crop sold for, by month' } : null,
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
    canSeeSales(farm) ? { key: 'sales', label: canSeeExpenses(farm) ? 'Money' : 'Sales', icon: 'cash-multiple', path: '/sales' } : null,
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
    { key: 'lists', title: 'Lists', links: listSections(farm) },
    { key: 'setup', title: 'Farm setup', links: setupSections(farm) },
  ]
    .map((g) => ({ ...g, links: g.links.filter((l) => !tabPaths.has(l.path)) }))
    .filter((g) => g.links.length);
}

export interface AddGroup {
  key: string;
  title: string;
  links: NavLink[];
}

/**
 * What the "+ Add" sheet offers, in three short groups, only what this person
 * may add. The same sheet on every tab, so nobody has to remember which tab
 * adds what.
 */
export function addGroups(farm: MemberFarm | null): AddGroup[] {
  const can = recordsAccess(farm);
  const field = farmCan(farm, 'field:write');
  return [
    {
      key: 'daily',
      title: 'Every day',
      links: links([
        field ? { key: 'work', label: 'Work', icon: 'clock-outline', path: '/owner-add-work' } : null,
        field ? { key: 'harvest', label: 'Harvest', icon: 'basket-plus', path: '/owner-add-harvest' } : null,
        field ? { key: 'photo', label: 'Photo update', icon: 'camera-plus', path: '/owner-photo-update' } : null,
      ]),
    },
    {
      key: 'money',
      title: 'Money',
      links: links([
        can.sales ? { key: 'sale', label: 'Sale', icon: 'cash-plus', path: '/sales?add=1' } : null,
        can.expenses ? { key: 'expense', label: 'Expense', icon: 'receipt-text-outline', path: '/expenses?add=1' } : null,
      ]),
    },
    {
      key: 'plants',
      title: 'Plants & trees',
      links: links([
        can.plantings ? { key: 'planting', label: 'Planting', icon: 'sprout', path: '/plantings?add=1' } : null,
        can.trees ? { key: 'check', label: 'Tree check', icon: 'pine-tree', path: '/trees?due=1' } : null,
        can.trees ? { key: 'tag-tree', label: 'Tag a tree', icon: 'tag-outline', path: '/trees?add=1' } : null,
      ]),
    },
  ].filter((g) => g.links.length);
}

/** Every "+ Add" choice in one list. */
export function addActions(farm: MemberFarm | null): NavLink[] {
  return addGroups(farm).flatMap((g) => g.links);
}

/**
 * Screens reached from the bottom tabs or the Field section tabs. Switching
 * between them is instant (no slide): a slide on every tab tap was too much
 * on the eyes. Screens opened on top (forms, More's pages) keep the normal
 * transition.
 */
// One string, not a list of quoted names: the icon-font check reads every quoted word (more is an icon name).
export const TAB_SCREENS: ReadonlySet<string> = new Set('owner harvests sales work photos trees plantings more workers reports'.split(' '));
