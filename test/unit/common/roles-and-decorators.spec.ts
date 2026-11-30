import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../../../src/common/guards/roles.guard';
import { ROLES_KEY, Roles } from '../../../src/common/decorators/roles.decorator';
import { getCurrentUser, CurrentUser } from '../../../src/common/decorators/current-user.decorator';
import { getFarmContext, CurrentFarm } from '../../../src/common/decorators/farm-context.decorator';
import type { FarmsService } from '../../../src/modules/farms/farms.service';
import { httpContext } from '../../helpers/mocks';

function guardWith(required: string[] | undefined, role = 'supervisor') {
  const reflector = { getAllAndOverride: vi.fn(() => required) } as unknown as Reflector;
  const farms = { resolveFarmForUser: vi.fn(async () => ({ role })) };
  return { guard: new RolesGuard(reflector, farms as unknown as FarmsService), farms };
}

describe('RolesGuard', () => {
  it('lets everyone through when no roles are required', async () => {
    expect(await guardWith(undefined).guard.canActivate(httpContext({}))).toBe(true);
    expect(await guardWith([]).guard.canActivate(httpContext({}))).toBe(true);
  });

  it('needs an authenticated user', async () => {
    await expect(guardWith(['admin']).guard.canActivate(httpContext({}))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('checks the role in the requested farm', async () => {
    const { guard, farms } = guardWith(['admin'], 'admin');
    const req = { user: { id: 'u1' }, headers: { 'x-farm-id': 'f9' } };
    expect(await guard.canActivate(httpContext(req))).toBe(true);
    expect(farms.resolveFarmForUser).toHaveBeenCalledWith('u1', 'f9');
  });

  it('rejects the wrong role (and works without headers)', async () => {
    const { guard, farms } = guardWith(['admin'], 'supervisor');
    await expect(guard.canActivate(httpContext({ user: { id: 'u1' } }))).rejects.toThrow(
      'Requires role: admin (you are supervisor)',
    );
    expect(farms.resolveFarmForUser).toHaveBeenCalledWith('u1', undefined);
  });
});

describe('decorators', () => {
  it('@Roles stores the roles as metadata', () => {
    class Ctl {
      @Roles('admin', 'supervisor')
      handler() {}
    }
    expect(new Reflector().get(ROLES_KEY, Ctl.prototype.handler)).toEqual(['admin', 'supervisor']);
  });

  it('@CurrentUser / @CurrentFarm read what the guards put on the request', () => {
    const ctx = httpContext({ user: { id: 'u1' }, farmContext: { farmId: 'f1' } });
    expect(getCurrentUser(undefined, ctx)).toEqual({ id: 'u1' });
    expect(getFarmContext(undefined, ctx)).toEqual({ farmId: 'f1' });
    expect(typeof CurrentUser).toBe('function');
    expect(typeof CurrentFarm).toBe('function');
  });
});
