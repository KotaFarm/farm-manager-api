import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '../guards/jwt-auth.guard';

/** Reads the authenticated user (set by JwtAuthGuard) from the request. */
export const getCurrentUser = (_data: unknown, ctx: ExecutionContext): AuthUser =>
  ctx.switchToHttp().getRequest().user;

/** Pulls the authenticated user into a handler param. */
export const CurrentUser = createParamDecorator(getCurrentUser);
