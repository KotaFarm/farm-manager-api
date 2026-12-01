import { ArrayUnique, IsArray, IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ACCEPTED_NAMES } from '../../../common/auth/permissions';

/** 4–6 digits. Short enough to type with dirty hands, long enough with lockout. */
const PIN_PATTERN = /^\d{4,6}$/;
const PIN_MESSAGE = 'PIN must be 4 to 6 digits';

export class CreateWorkerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @Matches(PIN_PATTERN, { message: PIN_MESSAGE })
  pin!: string;

  /**
   * Field access on the farm phone ("field:write" or "field:read"). Leave
   * out for the usual (add field entries). Other areas are ignored.
   */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ACCEPTED_NAMES, { each: true })
  permissions?: string[];
}

export class UpdateWorkerDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @Matches(PIN_PATTERN, { message: PIN_MESSAGE })
  pin?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** Field access on the farm phone ("field:write" or "field:read"). */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ACCEPTED_NAMES, { each: true })
  permissions?: string[];
}

export class DeviceSetupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  joinCode!: string;
}

export class WorkerLoginDto extends DeviceSetupDto {
  @Matches(/^[0-9a-f-]{36}$/i, { message: 'workerId must be a worker id' })
  workerId!: string;

  @Matches(PIN_PATTERN, { message: PIN_MESSAGE })
  pin!: string;
}
