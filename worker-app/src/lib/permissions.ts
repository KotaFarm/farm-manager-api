import type { MemberFarm, MemberRole, Permission, Session } from './types';

/**
 * What a signed-in Admin or Manager may do. Mirrors the API's
 * src/common/auth/permissions.ts; the API checks again on every request,
 * so the app only uses this to hide what a person can't use.
 */
export const PERMISSION_LABELS: Record<Permission, { en: string; hi: string }> = {
  work: { en: 'Work log', hi: 'काम' },
  harvests: { en: 'Harvests', hi: 'तुड़ाई' },
  plantings: { en: 'Plantings and trees', hi: 'रोपाई और पेड़' },
  sales: { en: 'Sales and customers', hi: 'बिक्री' },
  reports: { en: 'Reports, CSV and sales money', hi: 'रिपोर्ट' },
  'entries.edit': { en: "Fix or delete anyone's entries", hi: 'प्रविष्टि सुधारें या हटाएँ' },
  'staff.manage': { en: 'Workers, PINs and farm code', hi: 'कर्मचारी संभालें' },
  'farmCode.reset': { en: 'Make a new farm code', hi: 'नया फ़ार्म कोड' },
  'people.manage': { en: 'Invite people and set their permissions', hi: 'लोगों को जोड़ें' },
  'setup.manage': { en: 'Edit fields, work types and trees', hi: 'खेत और काम की सूची' },
};

export const PERMISSIONS = Object.keys(PERMISSION_LABELS) as Permission[];

/** The only features an Employee (PIN login) can be given. */
export const EMPLOYEE_PERMISSIONS: Permission[] = ['work', 'harvests', 'plantings'];

/** What each role starts with (same as the API). */
export const PRESETS: Record<MemberRole | 'worker', Permission[]> = {
  admin: ['reports', 'staff.manage', 'farmCode.reset', 'people.manage', 'setup.manage'],
  manager: ['work', 'harvests', 'plantings', 'sales', 'reports', 'entries.edit', 'staff.manage', 'setup.manage'],
  worker: ['work', 'harvests'],
};

export const ROLE_LABELS: Record<MemberRole, { en: string; hi: string }> = {
  admin: { en: 'Admin', hi: 'एडमिन' },
  manager: { en: 'Manager', hi: 'मैनेजर' },
};

/** 'supervisor' is the old name for manager. */
export function roleOf(role: string): MemberRole {
  return role === 'admin' ? 'admin' : 'manager';
}

/** May this person use `permission` on this farm? Older saved farms have no list: use the role's preset. */
export function farmCan(farm: MemberFarm | null, permission: Permission): boolean {
  if (!farm) return false;
  return (farm.permissions ?? PRESETS[roleOf(farm.role)]).includes(permission);
}

/** May the logged-in Employee use `permission`? Logins saved by older versions have no list: the Employee preset. */
export function workerCan(session: Session | null, permission: Permission): boolean {
  if (!session) return false;
  return (session.permissions ?? PRESETS.worker).includes(permission);
}
