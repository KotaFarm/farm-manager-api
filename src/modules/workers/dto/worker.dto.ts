import { ArrayUnique, IsArray, IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { EMPLOYEE_PERMISSIONS, type Permission } from '../../../common/auth/permissions';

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

  /** Features this Employee may use: work, harvests, plantings. Leave out for the usual (work only). */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(EMPLOYEE_PERMISSIONS, { each: true })
  permissions?: Permission[];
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

  /** Features this Employee may use: work, harvests, plantings. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(EMPLOYEE_PERMISSIONS, { each: true })
  permissions?: Permission[];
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
