import { describe, expect, it } from 'vitest';
import {
  ACCEPTED_NAMES,
  AREAS,
  PERMISSIONS,
  PRESETS,
  READ_ONLY_EVERYTHING,
  expandPermissions,
  memberPermissions,
  memberRole,
  normalizePermissions,
  workerPermissions,
} from '../../../src/common/auth/permissions';

describe('permission list', () => {
  it('has Read and Write for every area, but only Read for reports', () => {
    expect(PERMISSIONS).toContain('harvests:read');
    expect(PERMISSIONS).toContain('harvests:write');
    expect(PERMISSIONS).toContain('reports:read');
    expect(PERMISSIONS).not.toContain('reports:write');
    expect(PERMISSIONS).toHaveLength(AREAS.length * 2 - 1);
    expect(ACCEPTED_NAMES).toContain('staff.manage');
  });

  it('read-only everything is Read on every area', () => {
    expect(READ_ONLY_EVERYTHING).toHaveLength(AREAS.length);
    expect(READ_ONLY_EVERYTHING.every((p) => p.endsWith(':read'))).toBe(true);
  });
});

describe('role presets', () => {
  it('Admin reads everything and manages people, workers and setup, but writes no field entries', () => {
    const admin = expandPermissions(PRESETS.admin);
    expect(admin).toEqual(expect.arrayContaining(['work:read', 'sales:read', 'reports:read', 'people:write']));
    expect(admin).not.toContain('work:write');
    expect(admin).not.toContain('harvests:write');
  });

  it('Manager writes everything in the field; Employees record work and harvests', () => {
    expect(PRESETS.manager).toEqual(expect.arrayContaining(['work:write', 'sales:write', 'trees:write']));
    expect(PRESETS.manager).toContain('people:read');
    expect(PRESETS.worker).toEqual(['work:write', 'harvests:write']);
  });

  it('presets are already clean', () => {
    for (const list of Object.values(PRESETS)) expect(normalizePermissions(list)).toEqual(list);
  });
});

describe('normalizePermissions', () => {
  it('keeps one grant per area, the highest, in a fixed order', () => {
    expect(normalizePermissions(['sales:write', 'work:read', 'sales:read', 'work:read'])).toEqual([
      'work:read',
      'sales:write',
    ]);
  });

  it('drops unknown entries and Write on read-only areas', () => {
    expect(normalizePermissions(['reports:write', 'fly:read', 'work:delete', 3, null, 'toString'])).toEqual([]);
  });

  it('translates names saved before Read/Write, so nobody loses access', () => {
    expect(normalizePermissions(['reports'])).toEqual([
      'work:read', 'harvests:read', 'plantings:read', 'trees:read', 'sales:read', 'reports:read',
    ]);
    expect(normalizePermissions(['work', 'staff.manage', 'farmCode.reset', 'entries.edit'])).toEqual([
      'work:write',
      'workers:write',
    ]);
    expect(normalizePermissions(['setup.manage', 'people.manage', 'plantings', 'sales', 'harvests'])).toEqual([
      'harvests:write', 'plantings:write', 'trees:write', 'sales:write', 'people:write', 'setup:write',
    ]);
    // An old broad grant never lowers a newer Write.
    expect(normalizePermissions(['work:write', 'reports'])).toContain('work:write');
  });
});

describe('expandPermissions', () => {
  it('adds the Read that each Write includes', () => {
    expect(expandPermissions(['harvests:write', 'reports:read'])).toEqual([
      'harvests:read',
      'harvests:write',
      'reports:read',
    ]);
  });
});

describe('memberRole', () => {
  it('reads admin, and treats manager, the old supervisor and anything else as manager', () => {
    expect(memberRole('admin')).toBe('admin');
    expect(memberRole('manager')).toBe('manager');
    expect(memberRole('supervisor')).toBe('manager');
    expect(memberRole(null)).toBe('manager');
  });
});

describe('memberPermissions', () => {
  it("uses the person's own saved list, cleaned", () => {
    expect(memberPermissions('admin', ['work:write', 'work:write', 'fly', 3])).toEqual(['work:write']);
    expect(memberPermissions('manager', [])).toEqual([]);
  });

  it("falls back to the role's preset when nothing is saved", () => {
    expect(memberPermissions('admin', null)).toEqual([...PRESETS.admin]);
    expect(memberPermissions('supervisor', undefined)).toEqual([...PRESETS.manager]);
  });
});

describe('workerPermissions', () => {
  it('gives Employees their saved field areas only, or the Employee preset', () => {
    expect(workerPermissions(null)).toEqual(['work:write', 'harvests:write']);
    expect(workerPermissions(['trees:read', 'plantings:write'])).toEqual(['plantings:write', 'trees:read']);
    expect(workerPermissions(['reports:read', 'sales:write', 'people:write', 'work:read'])).toEqual(['work:read']);
    expect(workerPermissions(['harvests'])).toEqual(['harvests:write']); // old name
    expect(workerPermissions([])).toEqual([]);
  });
});
