import { describe, expect, it } from 'vitest';
import {
  ACCEPTED_NAMES,
  ACCEPTED_ROLES,
  AREAS,
  PERMISSIONS,
  PRESETS,
  expandPermissions,
  memberPermissions,
  memberRole,
  normalizePermissions,
  workerPermissions,
} from '../../../src/common/auth/permissions';

describe('permission list', () => {
  it('has Read and Write for each of the three areas', () => {
    expect(AREAS).toEqual(['field', 'sales', 'team']);
    expect(PERMISSIONS).toHaveLength(6);
    expect(ACCEPTED_NAMES).toEqual(expect.arrayContaining(['field:write', 'harvests:read', 'staff.manage']));
    expect(ACCEPTED_ROLES).toEqual(expect.arrayContaining(['owner', 'manager', 'viewer', 'admin']));
  });
});

describe('role presets', () => {
  it('Owner changes everything', () => {
    expect(PRESETS.owner).toEqual(['field:write', 'sales:write', 'team:write']);
  });

  it('Manager changes Field and Sales, and only views Team', () => {
    expect(PRESETS.manager).toEqual(['field:write', 'sales:write', 'team:read']);
  });

  it('Viewer views everything and changes nothing', () => {
    expect(PRESETS.viewer.every((p) => p.endsWith(':read'))).toBe(true);
    expect(PRESETS.viewer).toHaveLength(AREAS.length);
  });

  it('Worker adds field entries', () => {
    expect(PRESETS.worker).toEqual(['field:write']);
  });

  it('presets are already clean', () => {
    for (const list of Object.values(PRESETS)) expect(normalizePermissions(list)).toEqual(list);
  });
});

describe('normalizePermissions', () => {
  it('keeps one grant per area, the highest, in a fixed order', () => {
    expect(normalizePermissions(['team:read', 'field:read', 'team:write', 'field:read'])).toEqual([
      'field:read',
      'team:write',
    ]);
  });

  it('drops unknown entries', () => {
    expect(normalizePermissions(['fly:read', 'field:delete', 'field', 3, null, 'toString', 'toString:read'])).toEqual([]);
  });

  it('merges the nine older areas into the three, at the highest level', () => {
    expect(normalizePermissions(['work:read', 'harvests:write', 'reports:read', 'people:read', 'workers:write'])).toEqual([
      'field:write',
      'sales:read',
      'team:write',
    ]);
    expect(normalizePermissions(['trees:read', 'setup:read'])).toEqual(['field:read', 'team:read']);
  });

  it('translates the one-word names saved before Read/Write', () => {
    expect(normalizePermissions(['work'])).toEqual(['field:write']);
    expect(normalizePermissions(['reports'])).toEqual(['field:read', 'sales:read']);
    expect(normalizePermissions(['reports', 'sales'])).toEqual(['field:read', 'sales:write']);
    expect(normalizePermissions(['staff.manage'])).toEqual(['team:write']);
    expect(normalizePermissions(['entries.edit'])).toEqual([]);
  });
});

describe('expandPermissions', () => {
  it('adds the Read that each Write includes', () => {
    expect(expandPermissions(['field:write', 'team:read'])).toEqual(['field:read', 'field:write', 'team:read']);
  });
});

describe('memberRole', () => {
  it('reads old names: admin is Owner, supervisor and unknown are Manager', () => {
    expect(memberRole('owner')).toBe('owner');
    expect(memberRole('admin')).toBe('owner');
    expect(memberRole('viewer')).toBe('viewer');
    expect(memberRole('manager')).toBe('manager');
    expect(memberRole('supervisor')).toBe('manager');
    expect(memberRole(null)).toBe('manager');
  });
});

describe('memberPermissions', () => {
  it('uses the role preset when nothing is saved', () => {
    expect(memberPermissions('admin', null)).toEqual(PRESETS.owner);
    expect(memberPermissions('viewer', undefined)).toEqual(PRESETS.viewer);
  });

  it('uses the saved Custom list, translated', () => {
    expect(memberPermissions('manager', ['sales'])).toEqual(['sales:write']);
    expect(memberPermissions('owner', [])).toEqual([]);
  });
});

describe('workerPermissions', () => {
  it('is the worker preset unless a list is saved', () => {
    expect(workerPermissions(null)).toEqual(['field:write']);
  });

  it('keeps only Field from a saved list', () => {
    expect(workerPermissions(['harvests', 'sales:write', 'staff.manage'])).toEqual(['field:write']);
    expect(workerPermissions(['trees:read'])).toEqual(['field:read']);
    expect(workerPermissions([])).toEqual([]);
  });
});
