import { AREAS, MEMBER_ROLES, PRESETS, ROLE_LABELS, farmCan, levelOf, normalize, roleOf, workerCan } from '../../src/lib/permissions';
import { managerFarm, ownerFarm } from '../mocks/owner';

test('five areas and four fixed roles, each with English and Hindi labels', () => {
  expect(AREAS).toEqual(['field', 'sales', 'team', 'hours', 'setup']);
  expect(MEMBER_ROLES).toEqual(['owner', 'manager', 'office', 'viewer']);
  for (const r of MEMBER_ROLES) expect(ROLE_LABELS[r].hi && ROLE_LABELS[r].note).toBeTruthy();
  expect(ROLE_LABELS.office.en).toBe('Admin');
});

test('the role table (same as the API)', () => {
  expect(PRESETS.owner).toEqual(['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write']);
  expect(PRESETS.manager).toEqual(['field:write', 'sales:write', 'team:read', 'hours:read']);
  expect(PRESETS.office).toEqual(['team:write', 'hours:read']);
  expect(PRESETS.viewer).toEqual(['field:read', 'sales:read', 'team:read', 'hours:read']);
  expect(PRESETS.worker).toEqual(['field:write']);
});

test('roleOf reads old names: admin is Owner, supervisor is Manager', () => {
  expect(roleOf('admin')).toBe('owner');
  expect(roleOf('owner')).toBe('owner');
  expect(roleOf('office')).toBe('office');
  expect(roleOf('viewer')).toBe('viewer');
  expect(roleOf('supervisor')).toBe('manager');
});

test('levels: Write includes Read; older names are merged into today’s areas', () => {
  expect(levelOf(['field:write'], 'field')).toBe('write');
  expect(levelOf(['field:read'], 'field')).toBe('read');
  expect(levelOf([], 'field')).toBeNull();
  expect(levelOf(['harvests:read', 'trees:write'], 'field')).toBe('write');
  expect(levelOf(['staff.manage'], 'team')).toBe('write');
  expect(levelOf(['people.manage'], 'setup')).toBe('write');
  expect(levelOf(['reports'], 'hours')).toBe('read');
  expect(levelOf(['reports:read'], 'sales')).toBe('read');
  expect(normalize(['team:write', 'work:read', 'sales:read', 'people:read', 'fly'])).toEqual(['field:read', 'sales:read', 'team:write', 'setup:read']);
});

test("farmCan goes by the role only (a list saved by an older version is ignored)", () => {
  expect(farmCan(null, 'field:read')).toBe(false);
  expect(farmCan(ownerFarm, 'setup:write')).toBe(true);
  expect(farmCan({ ...ownerFarm, permissions: [] }, 'field:read')).toBe(true);
  expect(farmCan(managerFarm, 'field:write')).toBe(true);
  expect(farmCan(managerFarm, 'team:write')).toBe(false);
  expect(farmCan(managerFarm, 'setup:read')).toBe(false);
  expect(farmCan({ ...managerFarm, role: 'admin' }, 'setup:write')).toBe(true);
  expect(farmCan({ ...managerFarm, role: 'office' }, 'team:write')).toBe(true);
  expect(farmCan({ ...managerFarm, role: 'office' }, 'field:read')).toBe(false);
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
