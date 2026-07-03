import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';

/**
 * Restrict an endpoint to specific farm roles, e.g. @Roles('admin').
 * Role is evaluated against the user's membership in the farm the
 * request targets (X-Farm-Id header, or their primary farm).
 * Endpoints without @Roles accept any farm member.
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
