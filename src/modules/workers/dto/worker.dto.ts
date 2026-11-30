import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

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
