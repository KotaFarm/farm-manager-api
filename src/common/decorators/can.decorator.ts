import { SetMetadata } from '@nestjs/common';
import type { Permission } from '../auth/permissions';

export const PERMISSIONS_KEY = 'permissions';
export const MEMBERS_ONLY_KEY = 'membersOnly';

/**
 * Restrict an endpoint to people holding ANY of these permissions, e.g.
 * @Can('field:read'). Write includes Read. Checked by FarmAccessGuard
 * against the caller's permissions on the farm the request is for.
 * Endpoints without @Can are open to anyone on the farm.
 */
export const Can = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Only Google members (Owners, Managers, Viewers), never workers, even with Write:
 * for fixing or deleting entries, which workers never do.
 */
export const MembersOnly = () => SetMetadata(MEMBERS_ONLY_KEY, true);
