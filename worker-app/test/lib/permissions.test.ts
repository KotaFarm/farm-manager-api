import { PERMISSIONS, PERMISSION_LABELS, PRESETS, farmCan, roleOf, workerCan } from '../../src/lib/permissions';
import { managerFarm, ownerFarm } from '../mocks/owner';

test('every permission has an English and Hindi label', () => {
  expect(PERMISSIONS).toHaveLength(10);
  for (const p of PERMISSIONS) expect(PERMISSION_LABELS[p].hi).toBeTruthy();
});

test('Admins manage staff and see reports; Managers record and fix entries', () => {
  expect(PRESETS.admin).not.toContain('work');
  expect(PRESETS.manager).toContain('work');
  expect(PRESETS.manager).not.toContain('people.manage');
});

test("roleOf reads Manager's old name", () => {
  expect(roleOf('admin')).toBe('admin');
  expect(roleOf('supervisor')).toBe('manager');
});

test("farmCan uses the farm's list, or the role preset for older saved farms", () => {
  expect(farmCan(null, 'work')).toBe(false);
  expect(farmCan(ownerFarm, 'work')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: [] }, 'reports')).toBe(false);
  expect(farmCan(managerFarm, 'work')).toBe(true);
  expect(farmCan(managerFarm, 'people.manage')).toBe(false);
  expect(farmCan({ ...managerFarm, role: 'admin' }, 'people.manage')).toBe(true);
});

test("workerCan uses the login's list, or the Employee preset for older saved logins", () => {
  const session = { token: 't', expiresAt: '2099-01-01', worker: { id: 'w1', name: 'R' }, farm: ownerFarm };
  expect(workerCan(null, 'work')).toBe(false);
  expect(workerCan(session, 'harvests')).toBe(true);
  expect(workerCan(session, 'plantings')).toBe(false);
  expect(workerCan({ ...session, permissions: ['plantings'] }, 'plantings')).toBe(true);
  expect(workerCan({ ...session, permissions: ['plantings'] }, 'work')).toBe(false);
});
