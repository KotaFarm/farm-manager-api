/**
 * What a person may see and change on a farm, like AWS: each area of the
 * app has a Read and a Write permission ("harvests:read", "harvests:write").
 * Write includes Read. Reports can only be read.
 *
 * Every person starts from a role preset (Admin, Manager or Employee) and
 * the Admin sets None / Read / Write per area for each person. Members'
 * lists are stored on farm_memberships.permissions, Employees' (PIN-login
 * workers) on workers.permissions; NULL means "the role's preset". Lists
 * saved before Read/Write (e.g. "harvests", "entries.edit") are translated
 * when read, so nobody loses access.
 *
 * Employees only get field areas and only ever see and add their own
 * entries; fixing or deleting entries is for Google members (@MembersOnly).
 */
export const AREAS = [
  'work', // work log
  'harvests',
  'plantings',
  'trees', // tagged trees and tree checks
  'sales', // sales and customers
  'reports', // reports, CSV downloads, sales money (read only)
  'workers', // Employees, PINs, what they see, farm code
  'people', // Admins and Managers, invites, their permissions
  'setup', // fields (zones) and work types
] as const;

export type Area = (typeof AREAS)[number];
export type Level = 'read' | 'write';
export type Permission = `${Area}:${Level}`;

/** Areas that have no Write. */
export const READ_ONLY_AREAS: readonly Area[] = ['reports'];

/** The only areas an Employee (PIN login, no email) can be given. */
export const EMPLOYEE_AREAS: readonly Area[] = ['work', 'harvests', 'plantings', 'trees'];

export const PERMISSIONS: readonly Permission[] = AREAS.flatMap((a): Permission[] =>
  READ_ONLY_AREAS.includes(a) ? [`${a}:read`] : [`${a}:read`, `${a}:write`],
);

export const ADMIN = 'admin';
export const MANAGER = 'manager';
export const WORKER = 'worker';

export type MemberRole = typeof ADMIN | typeof MANAGER;
export const MEMBER_ROLES: readonly MemberRole[] = [ADMIN, MANAGER];

/** Read access to every area: the one-tap "read-only everything". */
export const READ_ONLY_EVERYTHING: readonly Permission[] = AREAS.map((a): Permission => `${a}:read`);

/** The permissions each role starts with. */
export const PRESETS: Record<MemberRole | typeof WORKER, readonly Permission[]> = {
  // Runs the farm's people and looks at everything; makes no field entries.
  admin: [
    'work:read', 'harvests:read', 'plantings:read', 'trees:read', 'sales:read', 'reports:read',
    'workers:write', 'people:write', 'setup:write',
  ],
  // Sees and does everything in the field.
  manager: [
    'work:write', 'harvests:write', 'plantings:write', 'trees:write', 'sales:write', 'reports:read',
    'workers:write', 'people:read', 'setup:write',
  ],
  worker: ['work:write', 'harvests:write'],
};

/** Names saved before Read/Write, and what each one meant. */
export const LEGACY: Record<string, readonly Permission[]> = {
  work: ['work:write'],
  harvests: ['harvests:write'],
  plantings: ['plantings:write', 'trees:write'],
  sales: ['sales:write'],
  reports: ['reports:read', 'work:read', 'harvests:read', 'plantings:read', 'trees:read', 'sales:read'],
  'entries.edit': [],
  'staff.manage': ['workers:write'],
  'farmCode.reset': ['workers:write'],
  'people.manage': ['people:write'],
  'setup.manage': ['setup:write', 'trees:write'],
};

/** Everything a client may send: today's names and the old ones (phones running an older app). */
export const ACCEPTED_NAMES: readonly string[] = [...PERMISSIONS, ...Object.keys(LEGACY)];

/**
 * One grant per area, the highest level given, in a fixed order. Old
 * names are translated; unknown entries and Write on read-only areas drop.
 */
export function normalizePermissions(list: readonly unknown[]): Permission[] {
  const level = new Map<Area, Level>();
  const give = (p: string) => {
    if (!(PERMISSIONS as readonly string[]).includes(p)) return;
    const [area, lvl] = p.split(':') as [Area, Level];
    if (level.get(area) !== 'write') level.set(area, lvl);
  };
  for (const item of list) {
    if (typeof item !== 'string') continue;
    if (Object.prototype.hasOwnProperty.call(LEGACY, item)) LEGACY[item].forEach(give);
    else give(item);
  }
  return AREAS.flatMap((a): Permission[] => (level.has(a) ? [`${a}:${level.get(a) as Level}`] : []));
}

/** Grants plus the Read that each Write includes: what the guard checks. */
export function expandPermissions(grants: readonly Permission[]): Permission[] {
  const all = new Set<string>(grants);
  for (const g of grants) all.add(g.replace(':write', ':read'));
  return PERMISSIONS.filter((p) => all.has(p));
}

/** Stored role → 'admin' | 'manager'. "supervisor" is manager's old name; anything else is manager. */
export function memberRole(stored: string | null | undefined): MemberRole {
  return stored === ADMIN ? ADMIN : MANAGER;
}

/** A member's grants: their own saved list, or their role's preset when none is saved. */
export function memberPermissions(role: string | null | undefined, stored: unknown): Permission[] {
  return Array.isArray(stored) ? normalizePermissions(stored) : [...PRESETS[memberRole(role)]];
}

/** An Employee's grants: their saved field areas only, or the Employee preset. */
export function workerPermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [...PRESETS.worker];
  return normalizePermissions(stored).filter((p) => EMPLOYEE_AREAS.includes(p.split(':')[0] as Area));
}
