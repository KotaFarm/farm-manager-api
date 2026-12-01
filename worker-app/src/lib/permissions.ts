import type { MemberFarm, MemberRole, Permission, Session } from './types';

/**
 * What a signed-in person may see and change. Three areas, matching the
 * owner tabs, each with Read or Write ("field:read", "field:write"); Write
 * includes Read. People get a role (Owner, Manager, Viewer); "Custom" sets
 * each area by hand. Mirrors the API's src/common/auth/permissions.ts. The
 * API checks again on every request, so the app only uses this to hide
 * what a person can't use.
 */
export type Area = 'field' | 'sales' | 'team';
export type Level = 'read' | 'write';

export const AREA_LABELS: Record<Area, { en: string; hi: string; note: string }> = {
  field: { en: 'Field', hi: 'खेत', note: 'Work log, harvests, plantings, trees and their reports' },
  sales: { en: 'Sales', hi: 'बिक्री', note: 'Sales, customers and sales reports' },
  team: { en: 'Team', hi: 'टीम', note: 'Workers, farm code, people, fields and work types' },
};

export const AREAS = Object.keys(AREA_LABELS) as Area[];

/** The only area a worker (PIN login) can be given. */
export const EMPLOYEE_AREAS: Area[] = ['field'];

/** What each role starts with (same as the API). */
export const PRESETS: Record<MemberRole | 'worker', Permission[]> = {
  owner: ['field:write', 'sales:write', 'team:write'],
  manager: ['field:write', 'sales:write', 'team:read'],
  viewer: ['field:read', 'sales:read', 'team:read'],
  worker: ['field:write'],
};

export const MEMBER_ROLES: MemberRole[] = ['owner', 'manager', 'viewer'];

export const ROLE_LABELS: Record<MemberRole, { en: string; hi: string; note: string }> = {
  owner: { en: 'Owner', hi: 'मालिक', note: 'Can change everything' },
  manager: { en: 'Manager', hi: 'मैनेजर', note: 'Changes Field and Sales, views Team' },
  viewer: { en: 'Viewer', hi: 'दर्शक', note: 'Views everything, changes nothing' },
};

/** Names saved by older app versions, and the area each is now part of (same as the API). */
const OLD_AREA: Record<string, Area> = {
  work: 'field', harvests: 'field', plantings: 'field', trees: 'field',
  sales: 'sales', reports: 'sales',
  workers: 'team', people: 'team', setup: 'team',
};
const OLD_WORDS: Record<string, Permission[]> = {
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

/** "admin" is Owner's old name; "supervisor" and anything unknown is Manager. */
export function roleOf(role: string): MemberRole {
  if (role === 'owner' || role === 'admin') return 'owner';
  return role === 'viewer' ? 'viewer' : 'manager';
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

/** The list with one area set to a level (null = None). */
export function withLevel(list: readonly string[], area: Area, level: Level | null): Permission[] {
  const rest = normalize(list).filter((p) => !p.startsWith(`${area}:`));
  return normalize(level ? [...rest, `${area}:${level}`] : rest);
}

/** The role whose preset is exactly this list, or null when it is Custom. */
export function presetOf(list: readonly string[]): MemberRole | null {
  const clean = normalize(list).join();
  return MEMBER_ROLES.find((r) => PRESETS[r].join() === clean) ?? null;
}

/** Does the list allow this? Write includes Read. */
function allows(list: readonly string[], permission: Permission): boolean {
  const [area, wanted] = permission.split(':') as [Area, Level];
  const level = levelOf(list, area);
  return level === 'write' || (level === 'read' && wanted === 'read');
}

/** May this person do `permission` on this farm? Older saved farms have no list: use the role's preset. */
export function farmCan(farm: MemberFarm | null, permission: Permission): boolean {
  if (!farm) return false;
  return allows(farm.permissions ?? PRESETS[roleOf(farm.role)], permission);
}

/** May the logged-in worker do `permission`? Logins saved by older versions have no list: the worker preset. */
export function workerCan(session: Session | null, permission: Permission): boolean {
  if (!session) return false;
  return allows(session.permissions ?? PRESETS.worker, permission);
}

/** "Owner", or "Custom: Field (write), Team (read)", for a summary line. */
export function describeAccess(list: readonly string[]): string {
  const role = presetOf(list);
  if (role) return ROLE_LABELS[role].en;
  const parts = normalize(list).map((p) => {
    const [area, level] = p.split(':') as [Area, Level];
    return `${AREA_LABELS[area].en} (${level})`;
  });
  return `Custom: ${parts.length ? parts.join(', ') : 'nothing yet'}`;
}
