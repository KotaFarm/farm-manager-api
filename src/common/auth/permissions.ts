/**
 * What a person may see and change on a farm. The app has three areas,
 * matching its tabs, and each has Read and Write ("field:read",
 * "field:write"). Write includes Read.
 *
 * - field: work log, harvests, plantings, trees and tree checks, and their reports
 * - sales: sales, customers and sales reports
 * - team:  workers (PINs, farm code), people (invites, access), zones and work types
 *
 * Each Google member has a role: Owner, Manager or Viewer, each with a
 * preset. "Custom" is a role plus a saved list of grants
 * (farm_memberships.permissions; NULL = the role's preset). Workers (PIN
 * login) add field entries and only ever see their own; they may fix or
 * delete their own work and harvest entries for 24 hours after saving
 * (common/auth/own-entry.ts). Everything else that edits is for Google
 * members (@MembersOnly).
 *
 * Lists and roles saved by older versions (nine areas, or one-word names
 * like "staff.manage", role "admin") are translated when read.
 */
export const AREAS = ['field', 'sales', 'team'] as const;

export type Area = (typeof AREAS)[number];
export type Level = 'read' | 'write';
export type Permission = `${Area}:${Level}`;

/** The only area a worker (PIN login, no email) can be given. */
export const EMPLOYEE_AREAS: readonly Area[] = ['field'];

export const PERMISSIONS: readonly Permission[] = AREAS.flatMap((a): Permission[] => [`${a}:read`, `${a}:write`]);

export const OWNER = 'owner';
export const MANAGER = 'manager';
export const VIEWER = 'viewer';
export const WORKER = 'worker';

export type MemberRole = typeof OWNER | typeof MANAGER | typeof VIEWER;
export const MEMBER_ROLES: readonly MemberRole[] = [OWNER, MANAGER, VIEWER];

/** Roles a client may send: today's and the old ones ("admin" is now Owner). */
export const ACCEPTED_ROLES: readonly string[] = [...MEMBER_ROLES, 'admin', 'supervisor'];

/** The permissions each role starts with. */
export const PRESETS: Record<MemberRole | typeof WORKER, readonly Permission[]> = {
  owner: ['field:write', 'sales:write', 'team:write'],
  manager: ['field:write', 'sales:write', 'team:read'],
  viewer: ['field:read', 'sales:read', 'team:read'],
  worker: ['field:write'],
};

/** Names saved by older versions, and the area each one is now part of. */
const OLD_AREA: Record<string, Area> = {
  work: 'field',
  harvests: 'field',
  plantings: 'field',
  trees: 'field',
  sales: 'sales',
  reports: 'sales',
  workers: 'team',
  people: 'team',
  setup: 'team',
};
const OLD_WORDS: Record<string, readonly Permission[]> = {
  work: ['field:write'],
  harvests: ['field:write'],
  plantings: ['field:write'],
  sales: ['sales:write'],
  reports: ['sales:read', 'field:read'],
  'entries.edit': [],
  'staff.manage': ['team:write'],
  'farmCode.reset': ['team:write'],
  'people.manage': ['team:write'],
  'setup.manage': ['team:write'],
};

/** Everything a client may send: today's names and the old ones (phones running an older app). */
export const ACCEPTED_NAMES: readonly string[] = [
  ...PERMISSIONS,
  ...Object.keys(OLD_AREA).flatMap((a) => [`${a}:read`, `${a}:write`]),
  ...Object.keys(OLD_WORDS),
];

const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** One old or new name → today's grants (unknown names give none). */
function translate(name: string): readonly Permission[] {
  if (own(OLD_WORDS, name)) return OLD_WORDS[name];
  const [area, level] = name.split(':');
  if (level !== 'read' && level !== 'write') return [];
  if ((AREAS as readonly string[]).includes(area)) return [`${area as Area}:${level}`];
  return own(OLD_AREA, area) ? [`${OLD_AREA[area]}:${level}`] : [];
}

/** One grant per area, the highest level given, in a fixed order. Old names are translated. */
export function normalizePermissions(list: readonly unknown[]): Permission[] {
  const level = new Map<Area, Level>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    for (const p of translate(item)) {
      const [area, lvl] = p.split(':') as [Area, Level];
      if (level.get(area) !== 'write') level.set(area, lvl);
    }
  }
  return AREAS.flatMap((a): Permission[] => (level.has(a) ? [`${a}:${level.get(a) as Level}`] : []));
}

/** Grants plus the Read that each Write includes: what the guard checks. */
export function expandPermissions(grants: readonly Permission[]): Permission[] {
  const all = new Set<string>(grants);
  for (const g of grants) all.add(g.replace(':write', ':read'));
  return PERMISSIONS.filter((p) => all.has(p));
}

/** Stored role → today's role. "admin" is Owner's old name; "supervisor" and anything unknown is Manager. */
export function memberRole(stored: string | null | undefined): MemberRole {
  if (stored === OWNER || stored === 'admin') return OWNER;
  return stored === VIEWER ? VIEWER : MANAGER;
}

/** A member's grants: their own saved list (Custom), or their role's preset when none is saved. */
export function memberPermissions(role: string | null | undefined, stored: unknown): Permission[] {
  return Array.isArray(stored) ? normalizePermissions(stored) : [...PRESETS[memberRole(role)]];
}

/** A worker's grants: their saved Field access only, or the worker preset. */
export function workerPermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [...PRESETS.worker];
  return normalizePermissions(stored).filter((p) => EMPLOYEE_AREAS.includes(p.split(':')[0] as Area));
}
