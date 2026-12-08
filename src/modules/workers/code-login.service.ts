import { BadRequestException, HttpStatus, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { coded, codedStatus } from '../../common/http/api-error';
import { FirebasePhone, PhoneTokenError } from '../../common/auth/firebase-phone';
import { maskPhone, normalizePhone } from '../../common/utils/phone';
import { LoginCodesRepository } from './login-codes.repository';
import { WorkersRepository } from './workers.repository';
import { WorkersService, type FarmKey } from './workers.service';
import type { CodeLoginDto, SendCodeDto } from './dto/worker.dto';

/** A code request is good for a sign-in this long. */
export const CODE_MINUTES = 10;
/** A worker waits this long before asking for another code. */
export const RESEND_SECONDS = 60;
/** Codes per worker per hour, and per day. */
export const WORKER_CODES_HOUR = 3;
export const WORKER_CODES_DAY = 10;
/** Codes per farm per day. */
export const FARM_CODES_DAY = 50;
/** Code requests per month for all farms together (`SMS_MONTHLY_CODES`). */
export const DEFAULT_MONTHLY_CODES = 300;
/** Rows are kept this long (the monthly count needs a month). */
const KEEP_DAYS = 40;

export const SMS_OFF_MESSAGE = "Sign-in codes by SMS aren't set up yet. Use your PIN.";
export const NO_PHONE_MESSAGE = 'No mobile number saved for you. Ask the farm owner to add it, or use your PIN.';
export const CODE_EXPIRED_MESSAGE = 'This code has expired. Ask for a new one.';
export const TYPE_PHONE_MESSAGE = 'Type your mobile number to get a code.';
export const WRONG_PHONE_MESSAGE = "That isn't the number saved for you. Check it, or ask the farm owner.";
export const BAD_PHONE_TOKEN_MESSAGE = "Couldn't confirm the code for your number. Ask for a new one, or use your PIN.";

export function monthlyCodes(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.SMS_MONTHLY_CODES);
  return env.SMS_MONTHLY_CODES?.trim() && Number.isInteger(n) && n >= 0 ? n : DEFAULT_MONTHLY_CODES;
}

/** Start of the month (UTC) that `now` is in. */
function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Sign-in with a code by SMS (Gagan, Dec 2026). On the farm phone a worker
 * taps their name and asks for a code. This API counts the request against
 * the limits and answers the number the owner saved for that worker (never
 * one typed on the phone); the app asks Firebase Phone Auth to text it and
 * check the code, then sends Firebase's ID token here. A token counts only
 * for that worker's saved number, and only with a request from the last
 * `CODE_MINUTES`, so the limits here also limit sign-ins.
 */
@Injectable()
export class CodeLoginService {
  constructor(
    private readonly workers: WorkersService,
    private readonly workerRepo: WorkersRepository,
    private readonly codes: LoginCodesRepository,
    private readonly firebase: FirebasePhone,
  ) {}

  /** Count a code request; answers the number to text, its last digits, and until when it works. */
  async send(dto: SendCodeDto) {
    if (!this.firebase.enabled()) throw coded(ServiceUnavailableException, 'SMS_OFF', SMS_OFF_MESSAGE);
    const { worker, open } = await this.worker(dto, dto.workerId);
    if (!worker.phone) throw coded(BadRequestException, 'NO_PHONE', NO_PHONE_MESSAGE);
    // Without the farm code anyone can reach these names, so the worker
    // types their own number and we answer only when it is the saved one.
    if (open && !dto.phone?.trim()) throw coded(BadRequestException, 'TYPE_PHONE', TYPE_PHONE_MESSAGE);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + CODE_MINUTES * 60_000);
    // Counted first, checked after: two requests at once see each other.
    const row = await this.codes.reserve(worker.farmId, worker.id, expiresAt);
    const use = await this.codes.usage(worker.farmId, worker.id, row.id, {
      hour: new Date(now.getTime() - 3600_000),
      day: new Date(now.getTime() - 86400_000),
      month: monthStart(now),
      prune: new Date(now.getTime() - KEEP_DAYS * 86400_000),
    });
    const refusal = limitMessage(use, now);
    if (refusal) {
      await this.codes.drop(row.id);
      throw codedStatus(HttpStatus.TOO_MANY_REQUESTS, 'CODE_LIMIT', refusal);
    }
    // A wrong number still counts against the limits, so numbers can't be guessed quickly.
    if (open && normalizePhone(dto.phone as string) !== worker.phone) {
      await this.codes.markUsed(row.id, now);
      throw coded(BadRequestException, 'WRONG_PHONE', WRONG_PHONE_MESSAGE);
    }
    return { phone: worker.phone, sentTo: maskPhone(worker.phone), expiresAt, resendAfterSeconds: RESEND_SECONDS };
  }

  /** Firebase's token for the typed code → the same login as a PIN gives. */
  async login(dto: CodeLoginDto) {
    if (!this.firebase.enabled()) throw coded(ServiceUnavailableException, 'SMS_OFF', SMS_OFF_MESSAGE);
    const { worker, farm } = await this.worker(dto, dto.workerId);
    let phone: string;
    try {
      phone = await this.firebase.verifiedPhone(dto.idToken);
    } catch (e) {
      if (e instanceof PhoneTokenError) throw coded(UnauthorizedException, 'BAD_PHONE_TOKEN', BAD_PHONE_TOKEN_MESSAGE);
      throw e;
    }
    if (!worker.phone || phone !== worker.phone) {
      throw coded(UnauthorizedException, 'BAD_PHONE_TOKEN', BAD_PHONE_TOKEN_MESSAGE);
    }
    const now = new Date();
    const open = await this.codes.latestOpen(worker.id, now);
    // First one wins: the same request can't sign in twice.
    if (!open || !(await this.codes.markUsed(open.id, now))) {
      throw coded(UnauthorizedException, 'CODE_EXPIRED', CODE_EXPIRED_MESSAGE);
    }
    await this.workerRepo.recordCodeLogin(worker.id);
    return this.workers.session(worker, farm);
  }

  /** The active worker on the farm this code (or open farm) opens, else 401 (same answers as a PIN login). */
  private async worker(key: FarmKey, workerId: string) {
    const [{ farm, open }, worker] = await Promise.all([this.workers.farmFor(key), this.workerRepo.findById(workerId)]);
    if (!worker || worker.farmId !== farm.id || !worker.active) {
      throw coded(UnauthorizedException, 'UNKNOWN_WORKER', 'Unknown worker');
    }
    return { worker, farm, open };
  }
}

function limitMessage(
  use: { workerHour: number; workerDay: number; farmDay: number; month: number; previousAt: Date | null },
  now: Date,
): string | null {
  if (use.previousAt && now.getTime() - use.previousAt.getTime() < RESEND_SECONDS * 1000) {
    return 'A code was just sent. Wait a minute before asking for another.';
  }
  if (use.workerHour > WORKER_CODES_HOUR) return 'Too many codes this hour. Try again later, or use your PIN.';
  if (use.workerDay > WORKER_CODES_DAY || use.farmDay > FARM_CODES_DAY) {
    return 'Too many codes today. Try again tomorrow, or use your PIN.';
  }
  if (use.month > monthlyCodes()) return 'Sign-in codes are used up for this month. Use your PIN.';
  return null;
}
