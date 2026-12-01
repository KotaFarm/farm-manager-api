import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY, Can } from '../../../src/common/decorators/can.decorator';
import { getCurrentUser, CurrentUser } from '../../../src/common/decorators/current-user.decorator';
import { getFarmContext, CurrentFarm } from '../../../src/common/decorators/farm-context.decorator';
import type { FarmsService } from '../../../src/modules/farms/farms.service';
import { httpContext } from '../../helpers/mocks';

describe('decorators', () => {
  it('@Can stores the permissions as metadata', () => {
    class Ctl {
      @Can('sales:write', 'reports:read')
      handler() {}
    }
    expect(new Reflector().get(PERMISSIONS_KEY, Ctl.prototype.handler)).toEqual(['sales:write', 'reports:read']);
  });

  it('@CurrentUser / @CurrentFarm read what the guards put on the request', () => {
    const ctx = httpContext({ user: { id: 'u1' }, farmContext: { farmId: 'f1' } });
    expect(getCurrentUser(undefined, ctx)).toEqual({ id: 'u1' });
    expect(getFarmContext(undefined, ctx)).toEqual({ farmId: 'f1' });
    expect(typeof CurrentUser).toBe('function');
    expect(typeof CurrentFarm).toBe('function');
  });
});
