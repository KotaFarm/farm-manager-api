import type { MemberFarm, MemberRole, Permission, Session } from './types';

/**
 * What a signed-in person may see and change, like AWS: Read or Write per
 * area ("harvests:read", "harvests:write"); Write includes Read; Reports
 * are read only. Mirrors the API's src/common/auth/permissions.ts. The API
 * checks again on every request, so the app only uses this to hide what a
 * person can't use.
 */
export type Area = 'work' | 'harvests' | 'plantings' | 'trees' | 'sales' | 'reports' | 'workers' | 'people' | 'setup';
export type Level = 'read' | 'write';

export const AREA_LABELS: Record<Area, { en: string; hi: string; note: string }> = {
  work: { en: 'Work log', hi: 'काम', note: 'Daily work entries' },
  harvests: { en: 'Harvests', hi: 'तुड़ाई', note: 'Harvest entries' },
  plantings: { en: 'Plantings', hi: 'रोपाई', note: 'Sowing and transplanting' },
  trees: { en: 'Trees', hi: 'पेड़', note: 'Tagged trees and tree checks' },
  sales: { en: 'Sales', hi: 'बिक्री', note: 'Sales, customers and money' },
  reports: { en: 'Reports', hi: 'रिपोर्ट', note: 'Hours, totals and CSV' },
  workers: { en: 'Workers', hi: 'कर्मचारी', note: 'PIN workers and the farm code' },
  people: { en: 'People', hi: 'लोग', note: 'Admins, Managers and their access' },
  setup: { en: 'Setup', hi: 'सेटअप', note: 'Fields and work types' },
};

export const AREAS = Object.keys(AREA_LABELS) as Area[];

/** Areas with Read only. */
export const READ_ONLY_AREAS: Area[] = ['reports'];

/** The only areas an Employee (PIN login) can be given. */
export const EMPLOYEE_AREAS: Area[] = ['work', 'harvests', 'plantings', 'trees'];

/** Read on every area: "read-only everything". */
export const READ_ONLY_EVERYTHING: Permission[] = AREAS.map((a): Permission => `${a}:read`);

/** What each role starts with (same as the API). */
export const PRESETS: Record<MemberRole | 'worker', Permission[]> = {
  admin: [
    'work:read', 'harvests:read', 'plantings:read', 'trees:read', 'sales:read', 'reports:read',
    'workers:write', 'people:write', 'setup:write',
  ],
  manager: [
    'work:write', 'harvests:write', 'plantings:write', 'trees:write', 'sales:write', 'reports:read',
    'workers:write', 'people:read', 'setup:write',
  ],
  worker: ['work:write', 'harvests:write'],
};

/** Names saved by older app versions, and what each meant (same as the API). */
const LEGACY: Record<string, Permission[]> = {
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

export const ROLE_LABELS: Record<MemberRole, { en: string; hi: string }> = {
  admin: { en: 'Admin', hi: 'एडमिन' },
  manager: { en: 'Manager', hi: 'मैनेजर' },
};

/** 'supervisor' is the old name for manager. */
export function roleOf(role: string): MemberRole {
  return role === 'admin' ? 'admin' : 'manager';
}

/** The level given for an area, or null for None. Old names are understood. */
export function levelOf(list: readonly string[], area: Area): Level | null {
  const grants = list.flatMap((p) => LEGACY[p] ?? [p]);
  if (grants.includes(`${area}:write`)) return READ_ONLY_AREAS.includes(area) ? 'read' : 'write';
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

/** May the logged-in Employee do `permission`? Logins saved by older versions have no list: the Employee preset. */
export function workerCan(session: Session | null, permission: Permission): boolean {
  if (!session) return false;
  return allows(session.permissions ?? PRESETS.worker, permission);
}

/** "Harvests (write), Trees (read)" or "nothing yet", for a summary line. */
export function describeAccess(list: readonly string[]): string {
  const parts = normalize(list).map((p) => {
    const [area, level] = p.split(':') as [Area, Level];
    return `${AREA_LABELS[area].en} (${level})`;
  });
  return parts.length ? parts.join(', ') : 'nothing yet';
}
