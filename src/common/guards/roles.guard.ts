import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { FarmsService } from '../../modules/farms/farms.service';
import type { AuthUser } from './jwt-auth.guard';

/**
 * Enforces @Roles(...) using the user's membership in the farm the
 * request targets. Must run AFTER JwtAuthGuard (which sets req.user).
 * No @Roles metadata → any authenticated farm member passes.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly farms: FarmsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const user: AuthUser | undefined = req.user;
    if (!user) throw new ForbiddenException('No authenticated user');

    const membership = await this.farms.resolveFarmForUser(
      user.id,
      req.headers?.['x-farm-id'],
    );

    if (!required.includes(membership.role)) {
      throw new ForbiddenException(
        `Requires role: ${required.join(' or ')} (you are ${membership.role})`,
      );
    }
    return true;
  }
}
