/**
 * What a person may see and do on a farm, one permission per feature.
 *
 * Every person starts from a role preset (Admin, Manager or Employee) and
 * the Admin can tick or untick single permissions per person. Members'
 * lists are stored on farm_memberships.permissions, Employees' (PIN-login
 * workers) on workers.permissions; NULL means "the role's preset".
 * Employees can only be given field features and only ever see their own
 * entries. The app shows a feature's screens only to people who have it.
 */
export const PERMISSIONS = [
  'work', // see and record work entries
  'harvests', // see and record harvests
  'plantings', // see and record plantings and tree checks
  'sales', // see and record sales and customers
  'reports', // reports, CSV downloads, sales money; read-only view of entries
  'entries.edit', // fix or delete anyone's entries
  'staff.manage', // add workers, set their PINs and tick boxes, see the farm code
  'farmCode.reset', // make a new farm code
  'people.manage', // invite Admins and Managers, set their permissions
  'setup.manage', // zones, activity types, trees
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ADMIN = 'admin';
export const MANAGER = 'manager';
export const WORKER = 'worker';

export type MemberRole = typeof ADMIN | typeof MANAGER;
export const MEMBER_ROLES: readonly MemberRole[] = [ADMIN, MANAGER];

/** The only permissions an Employee (PIN login, no email) can be given. */
export const EMPLOYEE_PERMISSIONS: readonly Permission[] = ['work', 'harvests', 'plantings'];

/** The permissions each role starts with. */
export const PRESETS: Record<MemberRole | typeof WORKER, readonly Permission[]> = {
  // Runs the farm's people and looks at the numbers; makes no entries.
  admin: ['reports', 'staff.manage', 'farmCode.reset', 'people.manage', 'setup.manage'],
  // Sees and does everything in the field.
  manager: ['work', 'harvests', 'plantings', 'sales', 'reports', 'entries.edit', 'staff.manage', 'setup.manage'],
  worker: ['work', 'harvests'],
};

/** Stored role → 'admin' | 'manager'. "supervisor" is manager's old name; anything else is manager. */
export function memberRole(stored: string | null | undefined): MemberRole {
  return stored === ADMIN ? ADMIN : MANAGER;
}

/** Keeps known permissions only, in the fixed order, without repeats. */
export function cleanPermissions(list: readonly unknown[]): Permission[] {
  return PERMISSIONS.filter((p) => list.includes(p));
}

/** A member's permissions: their own ticked list, or their role's preset when none is saved. */
export function memberPermissions(role: string | null | undefined, stored: unknown): Permission[] {
  return Array.isArray(stored) ? cleanPermissions(stored) : [...PRESETS[memberRole(role)]];
}

/** An Employee's permissions: their ticked field features, or the Employee preset. */
export function workerPermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [...PRESETS.worker];
  return cleanPermissions(stored).filter((p) => EMPLOYEE_PERMISSIONS.includes(p));
}
