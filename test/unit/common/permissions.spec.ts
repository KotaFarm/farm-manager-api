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
  it('has Read and Write for each of the five areas', () => {
    expect(AREAS).toEqual(['field', 'sales', 'team', 'hours', 'setup']);
    expect(PERMISSIONS).toHaveLength(10);
    expect(ACCEPTED_NAMES).toEqual(expect.arrayContaining(['field:write', 'harvests:read', 'staff.manage']));
    expect(ACCEPTED_ROLES).toEqual(expect.arrayContaining(['owner', 'manager', 'office', 'viewer', 'admin']));
  });
});

describe('role presets', () => {
  it('Owner changes everything, and is the only one with farm setup (people, roles, fields, work types)', () => {
    expect(PRESETS.owner).toEqual(['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write']);
    for (const role of ['manager', 'office', 'viewer', 'worker'] as const) {
      expect(PRESETS[role].some((p) => p.startsWith('setup:'))).toBe(false);
    }
  });

  it('Manager runs the field and sales, and only views workers', () => {
    expect(PRESETS.manager).toEqual(['field:write', 'sales:write', 'team:read', 'hours:read']);
  });

  it('Admin (office) handles workers and hours only: no field, sales or setup', () => {
    expect(PRESETS.office).toEqual(['team:write', 'hours:read']);
  });

  it('Viewer views everything but setup and changes nothing', () => {
    expect(PRESETS.viewer).toEqual(['field:read', 'sales:read', 'team:read', 'hours:read']);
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

  it('merges the nine older areas, at the highest level', () => {
    expect(normalizePermissions(['work:read', 'harvests:write', 'reports:read', 'people:read', 'workers:write'])).toEqual([
      'field:write',
      'sales:read',
      'team:write',
      'setup:read',
    ]);
    expect(normalizePermissions(['trees:read', 'setup:read'])).toEqual(['field:read', 'setup:read']);
  });

  it('translates the one-word names saved before Read/Write', () => {
    expect(normalizePermissions(['work'])).toEqual(['field:write']);
    expect(normalizePermissions(['reports'])).toEqual(['field:read', 'sales:read', 'hours:read']);
    expect(normalizePermissions(['reports', 'sales'])).toEqual(['field:read', 'sales:write', 'hours:read']);
    expect(normalizePermissions(['staff.manage'])).toEqual(['team:write']);
    expect(normalizePermissions(['people.manage'])).toEqual(['setup:write']);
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
    expect(memberRole('office')).toBe('office');
    expect(memberRole('viewer')).toBe('viewer');
    expect(memberRole('manager')).toBe('manager');
    expect(memberRole('supervisor')).toBe('manager');
    expect(memberRole(null)).toBe('manager');
  });
});

describe('memberPermissions', () => {
  it("is always the role's list", () => {
    expect(memberPermissions('admin')).toEqual(PRESETS.owner);
    expect(memberPermissions('viewer')).toEqual(PRESETS.viewer);
    expect(memberPermissions('office')).toEqual(PRESETS.office);
    expect(memberPermissions(undefined)).toEqual(PRESETS.manager);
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

describe('who may use what', () => {
  it('fields and work types are farm setup (Owner); the hours report is hours:read', async () => {
    const { Reflector } = await import('@nestjs/core');
    const { PERMISSIONS_KEY } = await import('../../../src/common/decorators/can.decorator');
    const catalog = await import('../../../src/modules/catalog/catalog.controllers');
    const { ReportsController } = await import('../../../src/modules/activities/activities.controllers');
    const r = new Reflector();
    expect(r.get(PERMISSIONS_KEY, ReportsController)).toEqual(['hours:read']);
    const writes = [catalog.ZonesController, catalog.ActivityTypesController].flatMap((ctl) => {
      const proto = ctl.prototype as unknown as Record<string, () => void>;
      return Object.getOwnPropertyNames(proto).map((name) => r.get(PERMISSIONS_KEY, proto[name])).filter(Boolean);
    });
    expect(writes).toHaveLength(4);
    expect(writes.every((w) => w.join() === 'setup:write')).toBe(true);
  });
});
