import {
  AREAS,
  AREA_LABELS,
  PRESETS,
  ROLE_LABELS,
  describeAccess,
  farmCan,
  levelOf,
  normalize,
  presetOf,
  roleOf,
  withLevel,
  workerCan,
} from '../../src/lib/permissions';
import { managerFarm, ownerFarm } from '../mocks/owner';

test('three areas and three roles, each with English and Hindi labels', () => {
  expect(AREAS).toEqual(['field', 'sales', 'team']);
  for (const a of AREAS) expect(AREA_LABELS[a].hi).toBeTruthy();
  for (const r of ['owner', 'manager', 'viewer'] as const) expect(ROLE_LABELS[r].note).toBeTruthy();
});

test('Owner changes everything; Manager changes Field and Sales and views Team; Viewer only views', () => {
  expect(PRESETS.owner).toEqual(['field:write', 'sales:write', 'team:write']);
  expect(PRESETS.manager).toEqual(['field:write', 'sales:write', 'team:read']);
  expect(PRESETS.viewer).toEqual(['field:read', 'sales:read', 'team:read']);
  expect(PRESETS.worker).toEqual(['field:write']);
});

test('roleOf reads old names: admin is Owner, supervisor is Manager', () => {
  expect(roleOf('admin')).toBe('owner');
  expect(roleOf('owner')).toBe('owner');
  expect(roleOf('viewer')).toBe('viewer');
  expect(roleOf('supervisor')).toBe('manager');
});

test('levels: Write includes Read; older names are merged into the three areas', () => {
  expect(levelOf(['field:write'], 'field')).toBe('write');
  expect(levelOf(['field:read'], 'field')).toBe('read');
  expect(levelOf([], 'field')).toBeNull();
  expect(levelOf(['harvests:read', 'trees:write'], 'field')).toBe('write');
  expect(levelOf(['staff.manage'], 'team')).toBe('write');
  expect(levelOf(['reports'], 'sales')).toBe('read');
  expect(levelOf(['reports:read'], 'sales')).toBe('read');
  expect(normalize(['team:write', 'work:read', 'sales:read', 'fly'])).toEqual(['field:read', 'sales:read', 'team:write']);
});

test('withLevel sets one area and keeps the rest', () => {
  expect(withLevel(['field:write'], 'sales', 'read')).toEqual(['field:write', 'sales:read']);
  expect(withLevel(['field:write', 'sales:read'], 'sales', 'write')).toEqual(['field:write', 'sales:write']);
  expect(withLevel(['field:write', 'sales:read'], 'field', null)).toEqual(['sales:read']);
});

test('presetOf names the role a list matches, or null for Custom', () => {
  expect(presetOf(['team:write', 'sales:write', 'field:write'])).toBe('owner');
  expect(presetOf(['work:read', 'reports:read', 'people:read'])).toBe('viewer'); // older names
  expect(presetOf(['field:write'])).toBeNull();
});

test("farmCan uses the farm's list, or the role preset for older saved farms", () => {
  expect(farmCan(null, 'field:read')).toBe(false);
  expect(farmCan(ownerFarm, 'team:write')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: [] }, 'field:read')).toBe(false);
  expect(farmCan({ ...ownerFarm, permissions: ['field:read'] }, 'field:read')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: ['field:read'] }, 'field:write')).toBe(false);
  expect(farmCan(managerFarm, 'field:write')).toBe(true);
  expect(farmCan(managerFarm, 'team:write')).toBe(false);
  expect(farmCan({ ...managerFarm, role: 'admin' }, 'team:write')).toBe(true);
  expect(farmCan({ ...managerFarm, role: 'viewer' }, 'sales:write')).toBe(false);
});

test("workerCan uses the login's list, or the worker preset for older saved logins", () => {
  const session = { token: 't', expiresAt: '2099-01-01', worker: { id: 'w1', name: 'R' }, farm: ownerFarm };
  expect(workerCan(null, 'field:write')).toBe(false);
  expect(workerCan(session, 'field:write')).toBe(true);
  expect(workerCan(session, 'sales:read')).toBe(false);
  expect(workerCan({ ...session, permissions: ['field:read'] }, 'field:write')).toBe(false);
  expect(workerCan({ ...session, permissions: ['harvests:write'] as never }, 'field:write')).toBe(true); // older app
});

test('describeAccess names the role, or lists a Custom set', () => {
  expect(describeAccess(PRESETS.manager)).toBe('Manager');
  expect(describeAccess(['field:write', 'team:read'])).toBe('Custom: Field (write), Team (read)');
  expect(describeAccess([])).toBe('Custom: nothing yet');
});
