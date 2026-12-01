import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';
import { ACCEPTED_NAMES, ACCEPTED_ROLES } from '../../../common/auth/permissions';

/** Role, and optionally Custom access, for someone who signs in with Google. */
export class SetAccessDto {
  /** 'owner', 'manager' or 'viewer' (old 'admin' is read as 'owner'). */
  @IsIn(ACCEPTED_ROLES)
  role!: string;

  /**
   * Custom access, one entry per area: "field", "sales" or "team" with
   * ":read" or ":write" (Write includes Read; leave an area out for None).
   * Leave the list out to use the role's preset (and follow it if the
   * preset changes later). Old names such as "harvests:write" are accepted.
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
}
