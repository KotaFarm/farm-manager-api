import type { MemberFarm, MemberRole, Permission, Session } from './types';

/**
 * What a signed-in person may see and change: the app's one place for
 * roles. Same table as the API's src/common/auth/permissions.ts (keep them
 * in step). Roles are fixed; each is a short list of abilities,
 * "<area>:read" or "<area>:write" (Write includes Read). Screens ask
 * `farmCan(farm, 'team:write')`, never a role name. The API checks again on
 * every request, so the app only uses this to hide what a person can't use.
 *
 * |               | field | sales | team  | hours | setup |
 * |---------------|-------|-------|-------|-------|-------|
 * | Owner         | write | write | write | read  | write |
 * | Manager       | write | write | read  | read  |   -   |
 * | Admin (office)|   -   |   -   | write | read  |   -   |
 * | Viewer        | read  | read  | read  | read  |   -   |
 * | Worker (PIN)  | write |   -   |   -   |   -   |   -   |
 */
export type Area = 'field' | 'sales' | 'team' | 'hours' | 'setup';
export type Level = 'read' | 'write';

export const AREAS: Area[] = ['field', 'sales', 'team', 'hours', 'setup'];

/** The only area a worker (PIN login) can be given. */
export const EMPLOYEE_AREAS: Area[] = ['field'];

/** What each role may do (same as the API). */
export const PRESETS: Record<MemberRole | 'worker', Permission[]> = {
  owner: ['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write'],
  manager: ['field:write', 'sales:write', 'team:read', 'hours:read'],
  office: ['team:write', 'hours:read'],
  viewer: ['field:read', 'sales:read', 'team:read', 'hours:read'],
  worker: ['field:write'],
};

export const MEMBER_ROLES: MemberRole[] = ['owner', 'manager', 'office', 'viewer'];

/** The office role is stored as "office" and shown as Admin ("admin" is Owner's old stored name). */
export const ROLE_LABELS: Record<MemberRole, { en: string; hi: string; note: string }> = {
  owner: { en: 'Owner', hi: 'मालिक', note: 'Everything, including people, roles, fields and work types' },
  manager: { en: 'Manager', hi: 'मैनेजर', note: 'Runs the field day to day: work, harvest, sales, plantings, trees, crops' },
  office: { en: 'Admin', hi: 'एडमिन', note: 'Office: workers, PINs, farm code and hours. No field or sales' },
  viewer: { en: 'Viewer', hi: 'दर्शक', note: 'Sees field, sales, workers and hours. Changes nothing' },
};

/** Names saved by older app versions, and the area each is now part of (same as the API). */
const OLD_AREA: Record<string, Area> = {
  work: 'field', harvests: 'field', plantings: 'field', trees: 'field',
  sales: 'sales', reports: 'sales',
  workers: 'team', people: 'setup', setup: 'setup',
};
const OLD_WORDS: Record<string, Permission[]> = {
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

/** "admin" is Owner's old name; "supervisor" and anything unknown is Manager. */
export function roleOf(role: string): MemberRole {
  if (role === 'owner' || role === 'admin') return 'owner';
  return role === 'office' || role === 'viewer' ? role : 'manager';
}

function translate(name: string): string[] {
  if (Object.prototype.hasOwnProperty.call(OLD_WORDS, name)) return OLD_WORDS[name];
  const [area, level] = name.split(':');
  return Object.prototype.hasOwnProperty.call(OLD_AREA, area) ? [`${OLD_AREA[area]}:${level}`] : [name];
}

/** The level given for an area, or null for None. Old names are understood. */
export function levelOf(list: readonly string[], area: Area): Level | null {
  const grants = list.flatMap(translate);
  if (grants.includes(`${area}:write`)) return 'write';
  return grants.includes(`${area}:read`) ? 'read' : null;
}

/** A clean list: one grant per area in a fixed order (old names translated). */
export function normalize(list: readonly string[]): Permission[] {
  return AREAS.flatMap((a): Permission[] => {
    const level = levelOf(list, a);
    return level ? [`${a}:${level}`] : [];
  });
}

/** Does the list allow this? Write includes Read. */
function allows(list: readonly string[], permission: Permission): boolean {
  const [area, wanted] = permission.split(':') as [Area, Level];
  const level = levelOf(list, area);
  return level === 'write' || (level === 'read' && wanted === 'read');
}

/** May this person do `permission` on this farm? Always from their role (a saved list may be from an older version). */
export function farmCan(farm: MemberFarm | null, permission: Permission): boolean {
  if (!farm) return false;
  return allows(PRESETS[roleOf(farm.role)], permission);
}

/** The farm code is for people who manage workers or record field work (they set up phones), not for a Viewer. */
export function canSeeFarmCode(farm: MemberFarm | null): boolean {
  return farmCan(farm, 'team:write') || farmCan(farm, 'field:write');
}

/** May the logged-in worker do `permission`? Logins saved by older versions have no list: the worker preset. */
export function workerCan(session: Session | null, permission: Permission): boolean {
  if (!session) return false;
  return allows(session.permissions ?? PRESETS.worker, permission);
}

