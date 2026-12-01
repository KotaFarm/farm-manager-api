import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  PRESETS,
  cleanPermissions,
  memberPermissions,
  memberRole,
  workerPermissions,
} from '../../../src/common/auth/permissions';

describe('role presets', () => {
  it('Admin manages staff and sees reports but records no entries', () => {
    expect(PRESETS.admin).toContain('people.manage');
    expect(PRESETS.admin).toContain('reports');
    expect(PRESETS.admin).not.toContain('work');
    expect(PRESETS.admin).not.toContain('sales');
  });

  it('Manager records and fixes everything in the field; Employees only record', () => {
    expect(PRESETS.manager).toEqual(
      expect.arrayContaining(['work', 'harvests', 'plantings', 'sales', 'reports', 'entries.edit']),
    );
    expect(PRESETS.manager).not.toContain('people.manage');
    expect(PRESETS.worker).toEqual(['work', 'harvests']);
  });

  it('presets only use known permissions', () => {
    for (const list of Object.values(PRESETS)) expect(cleanPermissions(list)).toEqual(list);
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
  it("uses the person's own ticks when saved, dropping unknown entries and repeats", () => {
    expect(memberPermissions('admin', ['work', 'work', 'fly', 3])).toEqual(['work']);
    expect(memberPermissions('manager', [])).toEqual([]);
    expect(memberPermissions('admin', [...PERMISSIONS].reverse())).toEqual([...PERMISSIONS]);
  });

  it("falls back to the role's preset when nothing is saved", () => {
    expect(memberPermissions('admin', null)).toEqual([...PRESETS.admin]);
    expect(memberPermissions('supervisor', undefined)).toEqual([...PRESETS.manager]);
  });
});

describe('workerPermissions', () => {
  it('gives Employees their ticked field features only, or the Employee preset', () => {
    expect(workerPermissions(null)).toEqual(['work', 'harvests']);
    expect(workerPermissions(['harvests', 'plantings'])).toEqual(['harvests', 'plantings']);
    expect(workerPermissions(['reports', 'sales', 'people.manage', 'work'])).toEqual(['work']);
    expect(workerPermissions([])).toEqual([]);
  });
});
