import { SetMetadata } from '@nestjs/common';
import type { Permission } from '../auth/permissions';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Restrict an endpoint to people holding ANY of these permissions, e.g.
 * @Can('reports'). Checked by FarmAccessGuard against the caller's
 * permissions on the farm the request is for. Endpoints without @Can are
 * open to anyone on the farm.
 */
export const Can = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);
