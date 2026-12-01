import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';
import { ACCEPTED_NAMES, MEMBER_ROLES, type MemberRole } from '../../../common/auth/permissions';

/** Role and tick boxes for an Admin or Manager. */
export class SetAccessDto {
  /** Starting role: 'admin' or 'manager'. */
  @IsIn(MEMBER_ROLES)
  role!: MemberRole;

  /**
   * What this person gets, one entry per area: "harvests:read" or
   * "harvests:write" (Write includes Read; leave an area out for None).
   * Leave the list out to use the role's preset (and follow it if the
   * preset changes later). Old names such as "harvests" are accepted.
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
