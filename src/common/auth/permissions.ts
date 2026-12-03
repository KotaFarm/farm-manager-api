/**
 * What a person may do on a farm: the one place roles are defined.
 *
 * Roles are fixed. Each role is a short list of abilities, written
 * "<area>:read" or "<area>:write" (Write includes Read). Endpoints ask for
 * an ability with @Can(...); nothing else checks a role name.
 *
 * Areas:
 * - field: work log, harvests, photos, plantings, trees, tree checks, crops
 * - sales: sales and customers
 * - team:  workers (add, PINs, farm code)
 * - hours: the labour-hours report (read only)
 * - setup: people and roles, farm profile, fields (zones), work types
 *
 * |               | field | sales | team  | hours | setup |
 * |---------------|-------|-------|-------|-------|-------|
 * | Owner         | write | write | write | read  | write |
 * | Manager       | write | write | read  | read  |   -   |
 * | Admin (office)|   -   |   -   | write | read  |   -   |
 * | Viewer        | read  | read  | read  | read  |   -   |
 * | Worker (PIN)  | write |   -   |   -   |   -   |   -   |
 *
 * Workers only ever see their own entries and may fix or delete their own
 * work and harvest entries for 24 hours (common/auth/own-entry.ts);
 * everything else that edits is for Google members (@MembersOnly).
 *
 * The office role is stored as "office" (shown as "Admin"), because the
 * stored name "admin" is Owner's old name. Saved per-person lists
 * ("Custom", farm_memberships.permissions) from older versions are ignored:
 * everyone gets their role's list. Old names sent by older phones are
 * still accepted and translated.
 */
export const AREAS = ['field', 'sales', 'team', 'hours', 'setup'] as const;

export type Area = (typeof AREAS)[number];
export type Level = 'read' | 'write';
export type Permission = `${Area}:${Level}`;

/** The only area a worker (PIN login, no email) can be given. */
export const EMPLOYEE_AREAS: readonly Area[] = ['field'];

export const PERMISSIONS: readonly Permission[] = AREAS.flatMap((a): Permission[] => [`${a}:read`, `${a}:write`]);

export const OWNER = 'owner';
export const MANAGER = 'manager';
export const OFFICE = 'office';
export const VIEWER = 'viewer';
export const WORKER = 'worker';

export type MemberRole = typeof OWNER | typeof MANAGER | typeof OFFICE | typeof VIEWER;
export const MEMBER_ROLES: readonly MemberRole[] = [OWNER, MANAGER, OFFICE, VIEWER];

/** Roles a client may send: today's and the old ones ("admin" is Owner's old name). */
export const ACCEPTED_ROLES: readonly string[] = [...MEMBER_ROLES, 'admin', 'supervisor'];

/** What each role may do. */
export const PRESETS: Record<MemberRole | typeof WORKER, readonly Permission[]> = {
  owner: ['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write'],
  manager: ['field:write', 'sales:write', 'team:read', 'hours:read'],
  office: ['team:write', 'hours:read'],
  viewer: ['field:read', 'sales:read', 'team:read', 'hours:read'],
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
  people: 'setup',
  setup: 'setup',
};
const OLD_WORDS: Record<string, readonly Permission[]> = {
  work: ['field:write'],
  harvests: ['field:write'],
  plantings: ['field:write'],
  sales: ['sales:write'],
  reports: ['sales:read', 'field:read', 'hours:read'],
  'entries.edit': [],
  'staff.manage': ['team:write'],
  'farmCode.reset': ['team:write'],
  'people.manage': ['setup:write'],
  'setup.manage': ['setup:write'],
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
  if (stored === OFFICE || stored === VIEWER) return stored;
  return MANAGER;
}

/** A member's abilities: always their role's list (saved Custom lists from older versions are ignored). */
export function memberPermissions(role: string | null | undefined): Permission[] {
  return [...PRESETS[memberRole(role)]];
}

/** A worker's grants: their saved Field access only, or the worker preset. */
export function workerPermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [...PRESETS.worker];
  return normalizePermissions(stored).filter((p) => EMPLOYEE_AREAS.includes(p.split(':')[0] as Area));
}

/**
 * Stored member role names (today's and old ones) whose role has this
 * ability, e.g. who gets told about a new harvest (`field:write`: Owners
 * and Managers). Lets a service find people by ability, never by role name.
 */
export function rolesWith(p: Permission): string[] {
  return ACCEPTED_ROLES.filter((r) => memberPermissions(r).includes(p));
}
