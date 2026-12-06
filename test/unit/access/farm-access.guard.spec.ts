import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { FarmAccessGuard } from '../../../src/modules/access/farm-access.guard';
import { AccessRepository } from '../../../src/modules/access/access.repository';
import type { FarmsService } from '../../../src/modules/farms/farms.service';
import type { WorkerTokenService } from '../../../src/common/auth/worker-token.service';
import type { JwtAuthGuard } from '../../../src/common/guards/jwt-auth.guard';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { httpContext, mockPrisma } from '../../helpers/mocks';

const worker = { id: 'w1', farmId: 'f1', name: 'Ramesh', tokenVersion: 2 };

function setup(required?: string[], membersOnly = false) {
  const reflector = { getAllAndOverride: vi.fn((key: string) => (key === 'permissions' ? required : membersOnly)) };
  const farms = { resolveFarmForUser: vi.fn(async () => ({ farmId: 'f1', role: 'admin' })) };
  const tokens = {
    isWorkerToken: vi.fn((t: string) => t.startsWith('worker')),
    isMemberPreviewToken: vi.fn((t: string) => t.startsWith('peek')),
    verify: vi.fn(async () => ({ workerId: 'w1', farmId: 'f1', version: 2 })),
    verifyMemberPreview: vi.fn(async () => ({ userId: 'u2', farmId: 'f1' })),
  };
  const access = { findActiveWorker: vi.fn(async () => worker) };
  const member = {
    canActivate: vi.fn(async (ctx) => {
      ctx.switchToHttp().getRequest().user = { id: 'u1', email: 'o@x.y' };
      return true;
    }),
  };
  const guard = new FarmAccessGuard(
    reflector as unknown as Reflector,
    farms as unknown as FarmsService,
    tokens as unknown as WorkerTokenService,
    access as unknown as AccessRepository,
    member as unknown as JwtAuthGuard,
  );
  return { guard, farms, tokens, access, member };
}

const req = (authorization?: string, farmId?: string) =>
  ({
    headers: { ...(authorization ? { authorization } : {}), ...(farmId ? { 'x-farm-id': farmId } : {}) },
  }) as Record<string, unknown>;

describe('FarmAccessGuard — workers', () => {
  it('accepts a valid worker token and fixes the farm', async () => {
    const { guard } = setup(['field:read']);
    const r = req('Bearer worker-token');
    expect(await guard.canActivate(httpContext(r))).toBe(true);
    expect(r.farmContext).toEqual({
      farmId: 'f1',
      role: 'worker',
      // The worker preset (Field Write), with the Read it includes.
      permissions: ['field:read', 'field:write'],
      principal: { kind: 'worker', workerId: 'w1', name: 'Ramesh' },
    });
  });

  it('rejects deactivated workers, other farms and old PIN versions', async () => {
    const s = setup();
    s.access.findActiveWorker.mockResolvedValueOnce(null as never);
    await expect(s.guard.canActivate(httpContext(req('Bearer worker-t')))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    s.access.findActiveWorker.mockResolvedValueOnce({ ...worker, farmId: 'f2' });
    await expect(s.guard.canActivate(httpContext(req('Bearer worker-t')))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    s.access.findActiveWorker.mockResolvedValueOnce({ ...worker, tokenVersion: 3 });
    await expect(s.guard.canActivate(httpContext(req('Bearer worker-t')))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('lets an Owner\'s "View as" preview login look but never change anything', async () => {
    const s = setup(['field:read']);
    s.tokens.verify.mockResolvedValue({ workerId: 'w1', farmId: 'f1', version: 2, preview: true } as never);
    for (const method of ['GET', 'head', undefined]) {
      const r: Record<string, unknown> = { ...req('Bearer worker-t'), method };
      expect(await s.guard.canActivate(httpContext(r))).toBe(true);
      expect(r.farmContext).toMatchObject({ role: 'worker', preview: true });
    }
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      await expect(s.guard.canActivate(httpContext({ ...req('Bearer worker-t'), method }))).rejects.toMatchObject({
        response: { code: 'PREVIEW_ONLY' },
      });
    }
    expect(s.access.findActiveWorker).toHaveBeenCalledTimes(3);
  });

  it('allows the own farm in X-Farm-Id but not another', async () => {
    const { guard } = setup();
    expect(await guard.canActivate(httpContext(req('Bearer worker-t', 'f1')))).toBe(true);
    await expect(guard.canActivate(httpContext(req('Bearer worker-t', 'f2')))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('keeps workers out of owner-only endpoints', async () => {
    const { guard } = setup(['reports', 'staff.manage']);
    await expect(guard.canActivate(httpContext(req('Bearer worker-t')))).rejects.toThrow(
      "Your role can't do this. Ask an Owner if you need it.",
    );
  });
});

describe('FarmAccessGuard — "View as" one member (e.g. one Manager)', () => {
  it("acts as that member with their current role on the token's farm, looking only", async () => {
    const s = setup(['field:read']);
    s.farms.resolveFarmForUser.mockResolvedValue({ farmId: 'f1', role: 'manager' } as never);
    for (const method of ['GET', 'head', undefined]) {
      const r: Record<string, unknown> = { ...req('Bearer peek-t', 'f1'), method };
      expect(await s.guard.canActivate(httpContext(r))).toBe(true);
      expect(r.farmContext).toEqual({
        farmId: 'f1',
        role: 'manager',
        permissions: expect.arrayContaining(['field:write', 'field:read']),
        principal: { kind: 'member', userId: 'u2' },
        preview: true,
      });
    }
    expect(s.farms.resolveFarmForUser).toHaveBeenCalledWith('u2', 'f1');
    // Never the Google guard: the token is ours.
    expect(s.member.canActivate).not.toHaveBeenCalled();
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      await expect(s.guard.canActivate(httpContext({ ...req('Bearer peek-t'), method }))).rejects.toMatchObject({
        response: { code: 'PREVIEW_ONLY' },
      });
    }
  });

  it('refuses another farm, and what their role may not do', async () => {
    const s = setup(['setup:write']);
    s.farms.resolveFarmForUser.mockResolvedValue({ farmId: 'f1', role: 'manager' } as never);
    await expect(s.guard.canActivate(httpContext(req('Bearer peek-t', 'f2')))).rejects.toMatchObject({
      response: { code: 'NOT_FARM_MEMBER' },
    });
    await expect(s.guard.canActivate(httpContext(req('Bearer peek-t')))).rejects.toMatchObject({
      response: { code: 'ROLE_CANT' },
    });
  });
});

describe('FarmAccessGuard — members', () => {
  it('authenticates with the Google guard and resolves the farm', async () => {
    const { guard, farms, member } = setup([]);
    const r = req('Bearer google-token', 'f1');
    expect(await guard.canActivate(httpContext(r))).toBe(true);
    expect(member.canActivate).toHaveBeenCalled();
    expect(farms.resolveFarmForUser).toHaveBeenCalledWith('u1', 'f1');
    expect(r.farmContext).toEqual({
      farmId: 'f1',
      role: 'owner', // saved as 'admin': Owner's old name
      permissions: ['field:read', 'field:write', 'sales:read', 'sales:write', 'team:read', 'team:write', 'hours:read', 'setup:read', 'setup:write'],
      principal: { kind: 'member', userId: 'u1', email: 'o@x.y' },
    });
  });

  it("checks a member against their role's list only", async () => {
    const { guard, farms } = setup(['field:write']);
    // Viewer preset: looks, adds nothing.
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'viewer' } as never);
    await expect(guard.canActivate(httpContext(req('Bearer g')))).rejects.toBeInstanceOf(ForbiddenException);
    // Manager (old name "supervisor") preset: may record work.
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'supervisor' } as never);
    const r = req('Bearer g');
    expect(await guard.canActivate(httpContext(r))).toBe(true);
    expect((r.farmContext as { role: string }).role).toBe('manager');
    // A Custom list saved by an older version is ignored: a Viewer still can't add.
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'viewer', permissions: ['field:write'] } as never);
    await expect(guard.canActivate(httpContext(req('Bearer g')))).rejects.toThrow("Your role can't do this");
    // ...and a Manager limited to Read by an older version may add again.
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'manager', permissions: ['field:read'] } as never);
    expect(await guard.canActivate(httpContext(req('Bearer g')))).toBe(true);
    // Admin (office) has no field access.
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'office' } as never);
    await expect(guard.canActivate(httpContext(req('Bearer g')))).rejects.toThrow("Your role can't do this");
  });

  it('keeps workers out of members-only endpoints (fixing or deleting entries), even with Write', async () => {
    const { guard } = setup(['field:write'], true);
    await expect(guard.canActivate(httpContext(req('Bearer worker-t')))).rejects.toThrow('Only someone who signs in with Google');
    const { guard: forMembers, farms } = setup(['field:write'], true);
    farms.resolveFarmForUser.mockResolvedValueOnce({ farmId: 'f1', role: 'manager' } as never);
    expect(await forMembers.canActivate(httpContext(req('Bearer g')))).toBe(true);
  });

  it('sends requests without a bearer token to the member guard (which rejects)', async () => {
    const { guard, member, tokens } = setup();
    member.canActivate.mockRejectedValueOnce(new UnauthorizedException('Missing bearer token'));
    await expect(guard.canActivate(httpContext({}))).rejects.toThrow('Missing bearer token');
    expect(tokens.isWorkerToken).not.toHaveBeenCalled();
    member.canActivate.mockRejectedValueOnce(new UnauthorizedException('Missing bearer token'));
    await expect(guard.canActivate(httpContext(req('Basic abc')))).rejects.toThrow('Missing bearer token');
  });
});

describe('AccessRepository', () => {
  it('finds only active workers on active farms', async () => {
    const prisma = mockPrisma();
    await new AccessRepository(prisma as unknown as PrismaService).findActiveWorker('w1');
    expect(prisma.worker.findFirst).toHaveBeenCalledWith({
      where: { id: 'w1', active: true, farm: { isActive: true } },
    });
  });
});

describe('FarmAccessGuard wiring', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => (s = setup()));
  it('reads permissions from handler and class', async () => {
    const reflector = (s.guard as unknown as { reflector: { getAllAndOverride: ReturnType<typeof vi.fn> } })
      .reflector;
    await s.guard.canActivate(httpContext(req('Bearer worker-t')));
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith('permissions', [expect.any(Function), expect.any(Function)]);
  });
});
