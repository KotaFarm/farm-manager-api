import { ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsJWT, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';
import { ACCEPTED_NAMES } from '../../../common/auth/permissions';

/** New PINs: 6 digits (a million choices; with the lockout, years to guess). */
const NEW_PIN_PATTERN = /^\d{6}$/;
const NEW_PIN_MESSAGE = 'PIN must be 6 digits';
/** Signing in still accepts the older 4- and 5-digit PINs until an owner replaces them. */
const PIN_PATTERN = /^\d{4,6}$/;
const PIN_MESSAGE = 'PIN must be 4 to 6 digits';
const EMAIL_MESSAGE = 'Enter a Gmail address like name@gmail.com';

export class CreateWorkerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  /** 6 digits. */
  @Matches(NEW_PIN_PATTERN, { message: NEW_PIN_MESSAGE })
  pin!: string;

  /** The worker's Gmail, so they can also sign in with Google. Optional. */
  @IsOptional()
  @ValidateIf((_, v) => v !== '')
  @IsEmail({}, { message: EMAIL_MESSAGE })
  @MaxLength(254)
  email?: string;

  /** Mobile number for sign-in codes by SMS (India or US, e.g. 98765 43210 or +1 555 234 5678); an empty string removes it. */
  @IsOptional()
  @IsString()
  @MaxLength(24)
  phone?: string;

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

  /** A new PIN: 6 digits. */
  @IsOptional()
  @Matches(NEW_PIN_PATTERN, { message: NEW_PIN_MESSAGE })
  pin?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** The worker's Gmail for Google sign-in; an empty string removes it. */
  @IsOptional()
  @ValidateIf((_, v) => v !== '')
  @IsEmail({}, { message: EMAIL_MESSAGE })
  @MaxLength(254)
  email?: string;

  /** Mobile number for sign-in codes by SMS (India or US, e.g. 98765 43210 or +1 555 234 5678); an empty string removes it. */
  @IsOptional()
  @IsString()
  @MaxLength(24)
  phone?: string;

  /** Field access on the farm phone ("field:write" or "field:read"). */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ACCEPTED_NAMES, { each: true })
  permissions?: string[];
}

/**
 * People & roles → Worker: give a worker a Gmail so they sign in with
 * Google straight into their worker account, no PIN needed. Names an
 * existing worker (`workerId`, or the same `name`) or makes a new one.
 */
export class InviteWorkerDto {
  /** The worker's Gmail (Google sign-in). */
  @IsEmail({}, { message: EMAIL_MESSAGE })
  @MaxLength(254)
  email!: string;

  /** The worker's name. An existing worker with this name gets the Gmail; otherwise a new worker is added. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  /** Give the Gmail to this existing worker instead of matching by name. */
  @IsOptional()
  @IsUUID('all', { message: 'workerId must be a worker id' })
  workerId?: string;
}

/**
 * Which farm a worker phone signs in to: its farm code, or (no code) the
 * farm's short name when that farm lets its workers sign in without one
 * (`WORKER_OPEN_FARMS`, default `kovana`). Without either: 401.
 */
export class DeviceSetupDto {
  /** The farm code the owner gave out. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  joinCode?: string;

  /** The farm's short name (slug), e.g. `kovana`, for a farm whose workers sign in without a code. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  farm?: string;
}

export class WorkerLoginDto extends DeviceSetupDto {
  @Matches(/^[0-9a-f-]{36}$/i, { message: 'workerId must be a worker id' })
  workerId!: string;

  @Matches(PIN_PATTERN, { message: PIN_MESSAGE })
  pin!: string;
}

/** Ask for a sign-in code by SMS: answers the number the owner saved for this worker, for Firebase to text. */
export class SendCodeDto extends DeviceSetupDto {
  @Matches(/^[0-9a-f-]{36}$/i, { message: 'workerId must be a worker id' })
  workerId!: string;

  /**
   * The worker's own mobile number, typed on the phone. Needed when signing
   * in without a farm code (anyone can reach those names), and it must be
   * the number the owner saved; with a farm code it is not needed.
   */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;
}

/** Sign in after typing the code from the SMS: Firebase's ID token for the verified number. */
export class CodeLoginDto extends SendCodeDto {
  @IsJWT({ message: 'Enter the code from the SMS again' })
  idToken!: string;
}

export class LinkGoogleDto {
  /** The worker's current PIN-login token from this phone. */
  @IsJWT()
  workerToken!: string;
}

/** A worker sets their own name. */
export class RenameSelfDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;
}
