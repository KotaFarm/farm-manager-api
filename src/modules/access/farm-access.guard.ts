import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../common/decorators/can.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { PREVIEW_ONLY_MESSAGE, WorkerTokenService } from '../../common/auth/worker-token.service';
import { WORKER_ROLE, type FarmContext } from '../../common/auth/principal';
import {
  expandPermissions,
  memberPermissions,
  memberRole,
  workerPermissions,
  type Permission,
} from '../../common/auth/permissions';
import { FarmsService } from '../farms/farms.service';
import { coded } from '../../common/http/api-error';
import { AccessRepository } from './access.repository';

/** Methods a "View as" preview login may use: looking only. */
const READS = ['GET', 'HEAD'];

/**
 * One guard for endpoints that both workers and members use.
 *  1. Authenticate: a worker PIN-login token, or a member's Google token.
 *  2. Resolve the farm: a worker's farm is fixed by their login; a member's
 *     comes from X-Farm-Id (must be a member), or their only farm
 *     (several farms and no header: 400 PICK_FARM).
 *  3. Enforce @Can(...): the caller needs one of the listed permissions
 *     (their role's list; Write includes Read), and @MembersOnly() keeps
 *     workers out.
 * FarmContext.permissions is the expanded list (every Read a Write gives).
 * Puts the result on req.farmContext (read it with @CurrentFarm()).
 */
@Injectable()
export class FarmAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly farms: FarmsService,
    private readonly workerTokens: WorkerTokenService,
    private readonly access: AccessRepository,
    private readonly memberGuard: JwtAuthGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.['authorization'] ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const requestedFarmId: string | undefined = req.headers?.['x-farm-id'];

    const farmContext =
      token && this.workerTokens.isWorkerToken(token)
        ? await this.workerContext(token, requestedFarmId, req.method)
        : token && this.workerTokens.isMemberPreviewToken(token)
          ? await this.memberPreviewContext(token, requestedFarmId, req.method)
          : await this.memberContext(context, req, requestedFarmId);

    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required?.length && !required.some((p) => farmContext.permissions.includes(p))) {
      throw coded(ForbiddenException, 'ROLE_CANT', "Your role can't do this. Ask an Owner if you need it.");
    }
    const membersOnly = this.reflector.getAllAndOverride<boolean>(MEMBERS_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (membersOnly && farmContext.principal.kind === 'worker') {
      throw coded(ForbiddenException, 'MEMBERS_ONLY', 'Only someone who signs in with Google can change or delete entries');
    }

    req.farmContext = farmContext;
    return true;
  }

  private async workerContext(token: string, requestedFarmId?: string, method?: string): Promise<FarmContext> {
    const claims = await this.workerTokens.verify(token);
    // An Owner's "View as Worker" preview may look but never change anything.
    if (claims.preview && !READS.includes((method ?? 'GET').toUpperCase())) {
      throw coded(ForbiddenException, 'PREVIEW_ONLY', PREVIEW_ONLY_MESSAGE);
    }
    const worker = await this.access.findActiveWorker(claims.workerId);
    if (!worker || worker.farmId !== claims.farmId || worker.tokenVersion !== claims.version) {
      throw coded(UnauthorizedException, 'LOGIN_EXPIRED', 'Login expired — please log in again');
    }
    if (requestedFarmId && requestedFarmId !== worker.farmId) {
      throw coded(ForbiddenException, 'NOT_FARM_MEMBER', 'Workers can only use their own farm');
    }
    return {
      farmId: worker.farmId,
      role: WORKER_ROLE,
      permissions: expandPermissions(workerPermissions(worker.permissions)),
      principal: { kind: 'worker', workerId: worker.id, name: worker.name },
      ...(claims.preview ? { preview: true as const } : {}),
    };
  }

  /**
   * An Owner's "View as" one member (e.g. one Manager): that person's role
   * on the token's farm, read fresh each time (a role change or removal
   * shows at once), looking only. Only this guard accepts such a login:
   * Google-only endpoints (JwtAuthGuard) refuse it as an invalid token.
   */
  private async memberPreviewContext(token: string, requestedFarmId?: string, method?: string): Promise<FarmContext> {
    const claims = await this.workerTokens.verifyMemberPreview(token);
    if (!READS.includes((method ?? 'GET').toUpperCase())) {
      throw coded(ForbiddenException, 'PREVIEW_ONLY', PREVIEW_ONLY_MESSAGE);
    }
    if (requestedFarmId && requestedFarmId !== claims.farmId) {
      throw coded(ForbiddenException, 'NOT_FARM_MEMBER', 'You are not a member of the requested farm');
    }
    // 403 NOT_FARM_MEMBER once they are no longer on the farm.
    const membership = await this.farms.resolveFarmForUser(claims.userId, claims.farmId);
    return {
      farmId: membership.farmId,
      role: memberRole(membership.role),
      permissions: expandPermissions(memberPermissions(membership.role)),
      principal: { kind: 'member', userId: claims.userId },
      preview: true,
    };
  }

  private async memberContext(
    context: ExecutionContext,
    req: { user?: AuthUser },
    requestedFarmId?: string,
  ): Promise<FarmContext> {
    await this.memberGuard.canActivate(context); // throws 401, else sets req.user
    const user = req.user as AuthUser;
    const membership = await this.farms.resolveFarmForUser(user.id, requestedFarmId);
    return {
      farmId: membership.farmId,
      role: memberRole(membership.role),
      permissions: expandPermissions(memberPermissions(membership.role)),
      principal: { kind: 'member', userId: user.id, email: user.email },
    };
  }
}
