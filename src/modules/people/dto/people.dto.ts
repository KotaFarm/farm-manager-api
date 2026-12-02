import { ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';
import { ACCEPTED_NAMES, ACCEPTED_ROLES } from '../../../common/auth/permissions';

/** The role of someone who signs in with Google. */
export class SetAccessDto {
  /** 'owner', 'manager', 'office' (shown as Admin) or 'viewer'. Old 'admin' is read as 'owner'. */
  @IsIn(ACCEPTED_ROLES)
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
}
