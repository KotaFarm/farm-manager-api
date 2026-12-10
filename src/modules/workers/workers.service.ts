import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PREVIEW_ONLY_MESSAGE, WorkerTokenService } from '../../common/auth/worker-token.service';
import {
  generateJoinCode,
  hashJoinCode,
  hashPin,
  verifyPin,
} from '../../common/auth/secrets';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { coded, codedStatus } from '../../common/http/api-error';
import { WorkersRepository } from './workers.repository';
import type { CreateWorkerDto, InviteWorkerDto, UpdateWorkerDto, WorkerLoginDto } from './dto/worker.dto';
import type { FarmContext } from '../../common/auth/principal';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { workerPermissions } from '../../common/auth/permissions';
import { maskPhone, normalizePhone } from '../../common/utils/phone';

/**
 * Farms (slugs) whose workers sign in without a farm code (Gagan, Dec 2026:
 * "the farm code is too complicated for them"): `WORKER_OPEN_FARMS`,
 * comma-separated, default `kovana`; `"-"` = none. Their phones open on the
 * names straight away; every other farm still needs its code.
 */
export function workerOpenFarms(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.WORKER_OPEN_FARMS;
  if (raw === undefined || !raw.trim()) return ['kovana'];
  return raw.split(',').map((s) => s.trim()).filter((s) => s && s !== '-');
}

/** Which farm a worker phone asks for: its farm code, or an open farm's slug. */
export interface FarmKey {
  joinCode?: string;
  farm?: string;
}

/** Wrong PINs allowed before the worker is locked out for a while. */
export const MAX_FAILED_PINS = 5;
/** The first lock; each further lock in a row doubles it, up to a day. */
export const LOCK_MINUTES = 15;
export const MAX_LOCK_MINUTES = 24 * 60;

/** How long the next lock lasts after `lockouts` locks in a row: 15 min, 30, 60 … 1 day. */
export function lockMinutes(lockouts: number): number {
  return Math.min(MAX_LOCK_MINUTES, LOCK_MINUTES * 2 ** Math.min(lockouts, 10));
}

const DUPLICATE_NAME = 'A worker with this name already exists on this farm';
const DUPLICATE_EMAIL = 'Another worker on this farm already uses this Gmail';
const DUPLICATE_PHONE = 'Another worker on this farm already has this mobile number';
export const BAD_PHONE = 'Enter an Indian mobile number like 98765 43210, or a US one starting with +1';

/** A typed mobile number → E.164; '' means none, undefined = not sent. 400 when it isn't one we can text. */
function cleanPhone(phone: string | undefined): string | null | undefined {
  if (phone === undefined) return undefined;
  if (!phone.trim()) return null;
  const e164 = normalizePhone(phone);
  if (!e164) throw new BadRequestException(BAD_PHONE);
  return e164;
}
export const NOT_A_WORKER =
  "This Google account isn't linked to a worker. Ask the farm owner to add your Gmail, or log in with your PIN and tap Link Google.";

/**
 * `pin_digits` 0 = no PIN yet: a worker an owner added by Gmail signs in
 * with Google only, until an owner sets a PIN.
 */
export const NO_PIN = 0;
export const NO_PIN_MESSAGE = 'No PIN yet. Sign in with Google, or ask the farm owner for a PIN.';
const HAS_MEMBER_ROLE =
  'This Gmail already has a role on People & roles. Tap Change on their card there and pick Worker.';

/** Lower-case and trim a typed email; '' means none. undefined = not sent. */
function cleanEmail(email: string | undefined): string | null | undefined {
  if (email === undefined) return undefined;
  return email.trim().toLowerCase() || null;
}

/**
 * True when a worker's name is only their Gmail (the whole address or the
 * part before @), which is what a worker added by Gmail is called until
 * they sign in with Google and we learn their real name.
 */
export function nameIsEmail(name: string, email: string | null | undefined): boolean {
  if (!email) return name.includes('@');
  const n = name.trim().toLowerCase();
  const e = email.trim().toLowerCase();
  return n === e || n === e.split('@')[0];
}

/** Which unique rule a save broke: the Gmail or (otherwise) the name. */
function duplicateError(e: unknown) {
  const target = String((e as { meta?: { target?: unknown } }).meta?.target ?? '');
  if (target.includes('phone')) return new ConflictException(DUPLICATE_PHONE);
  return new ConflictException(target.includes('email') ? DUPLICATE_EMAIL : DUPLICATE_NAME);
}

/** All rules for farm workers: managing them, and their PIN login. */
/** What to save for a worker: Field access only (old names translated); undefined = unchanged / preset. */
function employeeList(list: string[] | undefined): string[] | undefined {
  return list ? workerPermissions(list) : undefined;
}

type WorkerRow = {
  id: string;
  name: string;
  active: boolean;
  permissions: unknown;
  email: string | null;
  authUserId: string | null;
  pinDigits: number | null;
  phone?: string | null;
};

function summary(w: WorkerRow) {
  return {
    id: w.id,
    name: w.name,
    active: w.active,
    permissions: workerPermissions(w.permissions),
    email: w.email,
    googleLinked: !!w.authUserId,
    hasPin: w.pinDigits !== NO_PIN,
    phone: w.phone ?? null,
  };
}

@Injectable()
export class WorkersService {
  constructor(
    private readonly repo: WorkersRepository,
    private readonly tokens: WorkerTokenService,
  ) {}

  // ── Owner side ───────────────────────────────────────────

  async list(farmId: string) {
    const now = Date.now();
    const workers = await this.repo.list(farmId);
    return workers.map((w) => ({
      id: w.id,
      name: w.name,
      active: w.active,
      lastLoginAt: w.lastLoginAt,
      locked: !!w.lockedUntil && w.lockedUntil.getTime() > now,
      permissions: workerPermissions(w.permissions),
      /** True when their PIN is an old 4- or 5-digit one: give them a new 6-digit PIN. */
      shortPin: w.pinDigits !== null && w.pinDigits !== NO_PIN && w.pinDigits < 6,
      /** False when they were added by Gmail and sign in with Google only (no PIN yet). */
      hasPin: w.pinDigits !== NO_PIN,
      /** Gmail the worker can sign in with, if any. */
      email: w.email,
      /** True once they have signed in with Google at least once. */
      googleLinked: !!w.authUserId,
      /** Mobile number for sign-in codes by SMS (E.164), if any. */
      phone: w.phone ?? null,
    }));
  }

  async create(farmId: string, dto: CreateWorkerDto) {
    try {
      const worker = await this.repo.create(
        farmId,
        dto.name.trim(),
        await hashPin(dto.pin),
        dto.pin.length,
        employeeList(dto.permissions),
        cleanEmail(dto.email),
        cleanPhone(dto.phone),
      );
      return summary(worker);
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicateError(e);
      throw e;
    }
  }

  /**
   * People & roles → Worker. Gives a worker this Gmail, so a Google
   * sign-in with it opens their worker account straight away (no PIN).
   * Never makes a second worker for the same person: the worker named by
   * `workerId`, or with the same name, gets the Gmail; a worker that
   * already has it is returned as is. Otherwise a new worker is added with
   * no PIN (an owner can set one later for phones without Google).
   * Refused when the Gmail has a member role on this farm: the app signs
   * members in to the owner app first, so the worker account would never open.
   */
  async invite(farmId: string, dto: InviteWorkerDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.repo.hasMemberRole(farmId, email)) throw new ConflictException(HAS_MEMBER_ROLE);
    return this.assignGmail(farmId, email, dto);
  }

  /**
   * The no-duplicates part of `invite`, also used when People & roles
   * changes a member's role to Worker (PeopleService removes their member
   * access after this succeeds). `email` is already lower case.
   */
  async assignGmail(farmId: string, email: string, dto: { name?: string; workerId?: string }) {
    const name = dto.name?.trim() ?? '';
    const workers = await this.repo.list(farmId);

    const target = dto.workerId
      ? workers.find((w) => w.id === dto.workerId)
      : workers.find((w) => name && w.name.toLowerCase() === name.toLowerCase());
    if (dto.workerId && !target) throw new NotFoundException('Worker not found');
    const holder = workers.find((w) => w.email === email);
    if (holder) {
      if (target && target.id !== holder.id) throw new ConflictException(`${holder.name} already uses this Gmail`);
      if (holder.active) return { ...summary(holder), added: false };
    }
    const existing = holder ?? target;
    if (existing) {
      if (existing.email && existing.email !== email) {
        throw new ConflictException(
          `${existing.name} already signs in with ${existing.email}. Change it on the Workers screen.`,
        );
      }
      const worker = await this.repo.update(existing.id, {
        email: existing.email === email ? undefined : email,
        active: true,
      });
      return { ...summary(worker), added: false };
    }
    if (!name) throw new BadRequestException("Enter the worker's name");
    try {
      // A random secret no PIN can match; pin_digits 0 marks "no PIN yet".
      const worker = await this.repo.create(farmId, name, await hashPin(randomBytes(16).toString('hex')), NO_PIN, undefined, email);
      return { ...summary(worker), added: true };
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicateError(e);
      throw e;
    }
  }

  /**
   * People & roles: a worker becomes a member (Owner, Manager…). Returns
   * their Gmail for the invite, then `retire` turns the worker off (their
   * logins end; entries stay). The Gmail stays on the turned-off worker, so
   * changing them back to Worker finds the same record again.
   */
  /**
   * A worker's Gmail and, when they have signed in with Google, that account
   * (`userId`, a profile id): a role change can then make them a member at
   * once instead of waiting for their next sign-in.
   */
  async gmailOf(farmId: string, id: string): Promise<{ email: string; userId: string | null }> {
    const worker = await this.repo.findInFarm(farmId, id);
    if (!worker) throw new NotFoundException('Worker not found');
    if (!worker.email) throw new BadRequestException('Add a Gmail for this worker on the Workers screen first');
    return { email: worker.email, userId: worker.authUserId };
  }

  /** The Google account (profile id) linked to this farm's worker with that Gmail, if any. */
  async linkedAccount(farmId: string, email: string): Promise<string | null> {
    return (await this.repo.findLinkedByEmail(farmId, email))?.authUserId ?? null;
  }

  async retire(farmId: string, id: string) {
    return this.update(farmId, id, { active: false });
  }

  /**
   * Rename, reset the PIN, or (de)activate. A new PIN or deactivation
   * logs the worker out of every phone (their old tokens stop working).
   */
  async update(farmId: string, id: string, dto: UpdateWorkerDto) {
    const existing = await this.repo.findInFarm(farmId, id);
    if (!existing) throw new NotFoundException('Worker not found');

    const pinHash = dto.pin ? await hashPin(dto.pin) : undefined;
    const phone = cleanPhone(dto.phone);
    try {
      const worker = await this.repo.update(id, {
        name: dto.name?.trim(),
        pinHash,
        pinDigits: dto.pin?.length,
        active: dto.active,
        permissions: employeeList(dto.permissions),
        email: cleanEmail(dto.email) === existing.email ? undefined : cleanEmail(dto.email),
        phone,
        bumpTokenVersion: !!pinHash || dto.active === false,
        clearLock: !!pinHash,
      });
      return summary(worker);
    } catch (e) {
      if (isUniqueViolation(e)) throw duplicateError(e);
      throw e;
    }
  }

  /**
   * The farm's current join code, for the Workers screen. `code` is null
   * when there is none yet, or it was made before codes were kept readable
   * (then the owner makes a new one).
   */
  async getJoinCode(farmId: string) {
    const row = await this.repo.findJoinCode(farmId);
    return { code: row?.code ?? null, createdAt: row?.createdAt ?? null };
  }

  /**
   * Replace the join code for setting up farm phones. The old code stops
   * working for new phones and logins; workers' current logins stay valid
   * until they expire.
   */
  async regenerateJoinCode(farmId: string) {
    const code = generateJoinCode();
    const row = await this.repo.upsertJoinCode(farmId, code, hashJoinCode(code));
    return { code, createdAt: row.createdAt };
  }

  // ── Worker side (no Google account) ──────────────────────

  /**
   * Phone setup: farm code (or an open farm's slug) → farm name + the
   * workers to pick from. `sms` says a worker can get a code by SMS.
   */
  async deviceSetup(key: FarmKey) {
    const { farm, open } = await this.farmFor(key);
    const workers = await this.repo.listActive(farm.id);
    return {
      farm: { id: farm.id, name: farm.name, slug: farm.slug, timezone: farm.timezone },
      workers: workers.map((w) => ({
        id: w.id,
        name: w.name,
        // Only the last digits of a number, and only behind the farm code:
        // an open farm's names can be reached by anyone.
        phoneEnd: w.phone && !open ? maskPhone(w.phone) : null,
        sms: !!w.phone,
      })),
    };
  }

  /** Tap your name, enter your PIN → a login token for this phone. */
  async login(dto: WorkerLoginDto) {
    // Both lookups in one database round trip; the farm code is still checked first.
    const [farm, worker] = await Promise.all([
      this.farmFor(dto).then((f) => f.farm),
      this.repo.findById(dto.workerId),
    ]);
    if (!worker || worker.farmId !== farm.id || !worker.active) {
      throw coded(UnauthorizedException, 'UNKNOWN_WORKER', 'Unknown worker');
    }

    // Added by Gmail with no PIN yet: say so, and don't count it as a wrong PIN.
    if (worker.pinDigits === NO_PIN) throw coded(UnauthorizedException, 'NO_PIN', NO_PIN_MESSAGE);

    if (worker.lockedUntil && worker.lockedUntil.getTime() > Date.now()) {
      throw this.lockedError(worker.lockedUntil);
    }

    // Count this try before checking it, so parallel guesses can't skip the lock.
    if (!(await this.repo.reservePinTry(worker.id, MAX_FAILED_PINS))) {
      throw this.lockedError(new Date(Date.now() + LOCK_MINUTES * 60 * 1000));
    }

    if (!(await verifyPin(dto.pin, worker.pinHash))) {
      const updated = (await this.repo.findById(worker.id)) ?? { failedPinAttempts: MAX_FAILED_PINS, pinLockouts: 0 };
      if (updated.failedPinAttempts >= MAX_FAILED_PINS) {
        const until = new Date(Date.now() + lockMinutes(updated.pinLockouts ?? 0) * 60 * 1000);
        await this.repo.lock(worker.id, until);
        throw this.lockedError(until);
      }
      const left = MAX_FAILED_PINS - updated.failedPinAttempts;
      throw coded(UnauthorizedException, 'WRONG_PIN', `Wrong PIN — ${left} ${left === 1 ? 'try' : 'tries'} left`);
    }

    await this.repo.recordLogin(worker.id, dto.pin.length);
    return this.session(worker, farm);
  }

  /**
   * Google sign-in for a worker: the account must be linked to a worker
   * already, or carry the Gmail an owner typed for one (Google has verified
   * the address). The first match on an active farm wins. Links the account
   * on first use, so a later Gmail change by Google still finds the worker.
   */
  async googleLogin(user: AuthUser) {
    const email = user.email?.trim().toLowerCase() || null;
    const [worker] = await this.repo.findForGoogle(user.id, email);
    if (!worker) throw new ForbiddenException(NOT_A_WORKER);
    // Keep the Gmail an owner typed; fill it in only when there is none.
    const linked = await this.repo.linkGoogle(worker.id, user.id, worker.email ? null : email);
    const name = await this.nameFromGoogle(linked, user, email);
    return this.session({ ...worker, name }, worker.farm);
  }

  /**
   * A worker still called by their Gmail (added by email) gets the name on
   * their Google account. A name an owner or the worker typed is never
   * replaced, and a name another worker already has is left alone.
   */
  private async nameFromGoogle(worker: { id: string; name: string; email: string | null }, user: AuthUser, email: string | null) {
    if (!user.name || !nameIsEmail(worker.name, worker.email ?? email)) return worker.name;
    try {
      return (await this.repo.update(worker.id, { name: user.name })).name;
    } catch (e) {
      if (isUniqueViolation(e)) return worker.name;
      throw e;
    }
  }

  /**
   * A worker changes their own name (shown to the owner and on their
   * entries). The login stays as it is.
   */
  async renameSelf(ctx: FarmContext, name: string) {
    if (ctx.principal.kind !== 'worker') throw new ForbiddenException('Only a worker can change their name here');
    try {
      const worker = await this.repo.update(ctx.principal.workerId, { name: name.trim() });
      return { id: worker.id, name: worker.name };
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(DUPLICATE_NAME);
      throw e;
    }
  }

  /**
   * "Link Google" after a PIN login: the worker proves who they are with
   * their PIN-login token, and Google proves the account. From then on
   * they can sign in with Google on any phone.
   */
  async linkGoogle(user: AuthUser, workerToken: string) {
    const claims = await this.tokens.verify(workerToken);
    if (claims.preview) throw coded(ForbiddenException, 'PREVIEW_ONLY', PREVIEW_ONLY_MESSAGE);
    const worker = await this.repo.findById(claims.workerId);
    if (!worker || !worker.active || worker.farmId !== claims.farmId || worker.tokenVersion !== claims.version) {
      throw coded(UnauthorizedException, 'LOGIN_EXPIRED', 'Login expired — please log in again');
    }
    const email = user.email?.trim().toLowerCase() || null;
    try {
      const linked = await this.repo.linkGoogle(worker.id, user.id, email);
      return summary({ ...linked, name: await this.nameFromGoogle(linked, user, email) });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new ConflictException('This Google account is already linked to another worker on this farm');
      }
      throw e;
    }
  }

  /**
   * A fresh login for a worker whose login still works (FarmAccessGuard
   * checked it: active, same farm, PIN not changed since). Keeps phones
   * signed in while they are used, like any app; members renew with Google.
   */
  async renew(ctx: FarmContext) {
    if (ctx.principal.kind !== 'worker') throw new ForbiddenException('Only a worker login can be renewed');
    const worker = await this.repo.findWithFarm(ctx.principal.workerId);
    if (!worker || !worker.active || !worker.farm.isActive) {
      throw coded(UnauthorizedException, 'LOGIN_EXPIRED', 'Login expired — please log in again');
    }
    return this.session(worker, worker.farm);
  }

  /**
   * An Owner's "View as Worker": a read-only login as one of the farm's
   * workers, for an hour, so the Owner sees exactly what that worker sees.
   * FarmAccessGuard refuses every change made with it (403 PREVIEW_ONLY), it
   * can't be renewed or linked to Google, and it changes nothing about the
   * worker or the Owner (no PIN try, no login counted, no role change).
   */
  async preview(ctx: FarmContext, workerId: string) {
    const worker = await this.repo.findWithFarm(workerId);
    if (!worker || worker.farmId !== ctx.farmId || !worker.active) throw new NotFoundException('Worker not found');
    return { ...(await this.session(worker, worker.farm, { preview: true })), preview: true };
  }

  /** The login answer for a worker (also used by sign-in codes, `CodeLoginService`). */
  async session(
    worker: { id: string; farmId: string; tokenVersion: number; name: string; permissions: unknown },
    farm: { id: string; name: string; slug: string; timezone?: string },
    options: { preview?: boolean } = {},
  ) {
    const { token, expiresAt } = await this.tokens.sign(worker, options);
    return {
      token,
      expiresAt,
      worker: { id: worker.id, name: worker.name },
      farm: { id: farm.id, name: farm.name, slug: farm.slug, timezone: farm.timezone },
      /** What this worker may use, so the phone shows only those screens. */
      permissions: workerPermissions(worker.permissions),
    };
  }

  /**
   * The active farm a phone asks for: by farm code, else by slug when that
   * farm is open (`workerOpenFarms`); `open` is true for the second. 401
   * UNKNOWN_FARM_CODE otherwise (also for a slug that isn't open, without a
   * database lookup).
   */
  async farmFor(key: FarmKey): Promise<{ farm: NonNullable<Awaited<ReturnType<WorkersRepository['findFarmByJoinCode']>>>; open: boolean }> {
    if (key.joinCode) return { farm: await this.farmForCode(key.joinCode), open: false };
    const slug = key.farm?.trim().toLowerCase();
    const farm = slug && workerOpenFarms().includes(slug) ? await this.repo.findActiveFarmBySlug(slug) : null;
    if (!farm) throw coded(UnauthorizedException, 'UNKNOWN_FARM_CODE', 'Unknown farm code');
    return { farm, open: true };
  }

  /** The active farm for a farm code, else 401 UNKNOWN_FARM_CODE. */
  async farmForCode(joinCode: string) {
    const farm = await this.repo.findFarmByJoinCode(hashJoinCode(joinCode));
    if (!farm) throw coded(UnauthorizedException, 'UNKNOWN_FARM_CODE', 'Unknown farm code');
    return farm;
  }

  private lockedError(until: Date) {
    const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
    return codedStatus(
      HttpStatus.TOO_MANY_REQUESTS,
      'PIN_LOCKED',
      `Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }
}
