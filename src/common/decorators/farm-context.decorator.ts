import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { FarmContext } from '../auth/principal';

/** Reads the farm context that FarmAccessGuard attached to the request. */
export const getFarmContext = (_data: unknown, ctx: ExecutionContext): FarmContext =>
  ctx.switchToHttp().getRequest().farmContext;

/** Handler param: the farm, role and caller for this request. */
export const CurrentFarm = createParamDecorator(getFarmContext);
