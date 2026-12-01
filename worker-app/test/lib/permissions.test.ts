import {
  AREAS,
  AREA_LABELS,
  PRESETS,
  READ_ONLY_EVERYTHING,
  describeAccess,
  farmCan,
  levelOf,
  normalize,
  roleOf,
  withLevel,
  workerCan,
} from '../../src/lib/permissions';
import { managerFarm, ownerFarm } from '../mocks/owner';

test('every area has an English and Hindi label; read-only everything reads them all', () => {
  for (const a of AREAS) expect(AREA_LABELS[a].hi).toBeTruthy();
  expect(READ_ONLY_EVERYTHING).toHaveLength(AREAS.length);
});

test('Admins read everything and manage people; Managers write in the field', () => {
  expect(PRESETS.admin).toContain('sales:read');
  expect(PRESETS.admin).not.toContain('work:write');
  expect(PRESETS.manager).toContain('work:write');
  expect(PRESETS.manager).toContain('people:read');
});

test("roleOf reads Manager's old name", () => {
  expect(roleOf('admin')).toBe('admin');
  expect(roleOf('supervisor')).toBe('manager');
});

test('levels: Write includes Read; Reports have no Write; old names are understood', () => {
  expect(levelOf(['harvests:write'], 'harvests')).toBe('write');
  expect(levelOf(['harvests:read'], 'harvests')).toBe('read');
  expect(levelOf([], 'harvests')).toBeNull();
  expect(levelOf(['reports:write'], 'reports')).toBe('read');
  expect(levelOf(['staff.manage'], 'workers')).toBe('write');
  expect(levelOf(['reports'], 'sales')).toBe('read');
  expect(normalize(['sales:write', 'work:read', 'sales:read', 'fly'])).toEqual(['work:read', 'sales:write']);
});

test('withLevel sets one area and keeps the rest', () => {
  expect(withLevel(['work:write'], 'sales', 'read')).toEqual(['work:write', 'sales:read']);
  expect(withLevel(['work:write', 'sales:read'], 'sales', 'write')).toEqual(['work:write', 'sales:write']);
  expect(withLevel(['work:write', 'sales:read'], 'work', null)).toEqual(['sales:read']);
});

test("farmCan uses the farm's list, or the role preset for older saved farms", () => {
  expect(farmCan(null, 'work:read')).toBe(false);
  expect(farmCan(ownerFarm, 'work:write')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: [] }, 'reports:read')).toBe(false);
  expect(farmCan({ ...ownerFarm, permissions: ['work:read'] }, 'work:read')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: ['work:read'] }, 'work:write')).toBe(false);
  expect(farmCan(managerFarm, 'work:write')).toBe(true);
  expect(farmCan(managerFarm, 'people:write')).toBe(false);
  expect(farmCan({ ...managerFarm, role: 'admin' }, 'people:write')).toBe(true);
});

test("workerCan uses the login's list, or the Employee preset for older saved logins", () => {
  const session = { token: 't', expiresAt: '2099-01-01', worker: { id: 'w1', name: 'R' }, farm: ownerFarm };
  expect(workerCan(null, 'work:write')).toBe(false);
  expect(workerCan(session, 'harvests:write')).toBe(true);
  expect(workerCan(session, 'plantings:read')).toBe(false);
  expect(workerCan({ ...session, permissions: ['plantings:read'] }, 'plantings:read')).toBe(true);
  expect(workerCan({ ...session, permissions: ['plantings:read'] }, 'plantings:write')).toBe(false);
  expect(workerCan({ ...session, permissions: ['plantings'] as never }, 'trees:write')).toBe(true); // old name
});

test('describeAccess', () => {
  expect(describeAccess(['harvests:write', 'trees:read'])).toBe('Harvests (write), Trees (read)');
  expect(describeAccess([])).toBe('nothing yet');
});
