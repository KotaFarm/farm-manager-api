import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ACCEPTED_NAMES, ACCEPTED_ROLES } from '../../../common/auth/permissions';

/** People & roles can also make someone a worker (Google sign-in to a worker account). */
export const WORKER = 'worker';

/** The role of someone who signs in with Google. */
export class SetAccessDto {
  /**
   * 'owner', 'manager', 'office' (shown as Admin), 'viewer' or 'worker'.
   * Old 'admin' is read as 'owner'. 'worker' moves the person to a worker
   * record (linked or made) and ends their member access.
   */
  @IsIn([...ACCEPTED_ROLES, WORKER])
  role!: string;

  /**
   * Ignored: roles are fixed now. Still accepted so older apps that send
   * a Custom list keep working; the person gets the role's abilities.
   */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ACCEPTED_NAMES, { each: true })
  permissions?: string[];
}

export class InviteDto extends SetAccessDto {
  /** The Google email they will sign in with. */
  @IsEmail()
  @MaxLength(200)
  email!: string;

  /** Role 'worker' only: the worker's name (default: the start of the email). */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;
}

/** A worker's role on People & roles: 'worker' (no change) or a member role. */
export class SetWorkerRoleDto {
  @IsIn([...ACCEPTED_ROLES, WORKER])
  role!: string;
}
