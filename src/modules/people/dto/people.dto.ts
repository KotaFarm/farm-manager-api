import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';
import { MEMBER_ROLES, PERMISSIONS, type MemberRole, type Permission } from '../../../common/auth/permissions';

/** Role and tick boxes for an Admin or Manager. */
export class SetAccessDto {
  /** Starting role: 'admin' or 'manager'. */
  @IsIn(MEMBER_ROLES)
  role!: MemberRole;

  /**
   * The permissions this person gets. Leave out to use the role's preset
   * (and follow it if the preset changes later).
   */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(PERMISSIONS, { each: true })
  permissions?: Permission[];
}

export class InviteDto extends SetAccessDto {
  /** The Google email they will sign in with. */
  @IsEmail()
  @MaxLength(200)
  email!: string;
}
