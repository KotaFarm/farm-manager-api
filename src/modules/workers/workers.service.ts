import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { WorkerTokenService } from '../../common/auth/worker-token.service';
import {
  generateJoinCode,
  hashJoinCode,
  hashPin,
  verifyPin,
} from '../../common/auth/secrets';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { WorkersRepository } from './workers.repository';
import type { CreateWorkerDto, UpdateWorkerDto, WorkerLoginDto } from './dto/worker.dto';
import { workerPermissions } from '../../common/auth/permissions';

/** Wrong PINs allowed before the worker is locked out for a while. */
export const MAX_FAILED_PINS = 5;
export const LOCK_MINUTES = 15;

const DUPLICATE_NAME = 'A worker with this name already exists on this farm';

/** All rules for farm workers: managing them, and their PIN login. */
/** What to save for an Employee: their field areas only (old names translated); undefined = unchanged / preset. */
function employeeList(list: string[] | undefined): string[] | undefined {
  return list ? workerPermissions(list) : undefined;
}

function summary(w: { id: string; name: string; active: boolean; permissions: unknown }) {
  return { id: w.id, name: w.name, active: w.active, permissions: workerPermissions(w.permissions) };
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
    }));
  }

  async create(farmId: string, dto: CreateWorkerDto) {
    try {
      const worker = await this.repo.create(farmId, dto.name.trim(), await hashPin(dto.pin), employeeList(dto.permissions));
      return summary(worker);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(DUPLICATE_NAME);
      throw e;
    }
  }

  /**
   * Rename, reset the PIN, or (de)activate. A new PIN or deactivation
   * logs the worker out of every phone (their old tokens stop working).
   */
  async update(farmId: string, id: string, dto: UpdateWorkerDto) {
    const existing = await this.repo.findInFarm(farmId, id);
    if (!existing) throw new NotFoundException('Worker not found');

    const pinHash = dto.pin ? await hashPin(dto.pin) : undefined;
    try {
      const worker = await this.repo.update(id, {
        name: dto.name?.trim(),
        pinHash,
        active: dto.active,
        permissions: employeeList(dto.permissions),
        bumpTokenVersion: !!pinHash || dto.active === false,
        clearLock: !!pinHash,
      });
      return summary(worker);
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(DUPLICATE_NAME);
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

  /** Phone setup: farm code → farm name + the workers to pick from. */
  async deviceSetup(joinCode: string) {
    const farm = await this.farmForCode(joinCode);
    const workers = await this.repo.listActive(farm.id);
    return { farm: { id: farm.id, name: farm.name, slug: farm.slug }, workers };
  }

  /** Tap your name, enter your PIN → a login token for this phone. */
  async login(dto: WorkerLoginDto) {
    // Both lookups in one database round trip; the farm code is still checked first.
    const [farm, worker] = await Promise.all([
      this.farmForCode(dto.joinCode),
      this.repo.findById(dto.workerId),
    ]);
    if (!worker || worker.farmId !== farm.id || !worker.active) {
      throw new UnauthorizedException('Unknown worker');
    }

    if (worker.lockedUntil && worker.lockedUntil.getTime() > Date.now()) {
      throw this.lockedError(worker.lockedUntil);
    }

    if (!(await verifyPin(dto.pin, worker.pinHash))) {
      const updated = await this.repo.incrementFailedPin(worker.id);
      if (updated.failedPinAttempts >= MAX_FAILED_PINS) {
        const until = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
        await this.repo.lock(worker.id, until);
        throw this.lockedError(until);
      }
      const left = MAX_FAILED_PINS - updated.failedPinAttempts;
      throw new UnauthorizedException(`Wrong PIN — ${left} ${left === 1 ? 'try' : 'tries'} left`);
    }

    await this.repo.recordLogin(worker.id);
    const { token, expiresAt } = await this.tokens.sign(worker);
    return {
      token,
      expiresAt,
      worker: { id: worker.id, name: worker.name },
      farm: { id: farm.id, name: farm.name, slug: farm.slug },
      /** What this Employee may use, so the phone shows only those screens. */
      permissions: workerPermissions(worker.permissions),
    };
  }

  private async farmForCode(joinCode: string) {
    const farm = await this.repo.findFarmByJoinCode(hashJoinCode(joinCode));
    if (!farm) throw new UnauthorizedException('Unknown farm code');
    return farm;
  }

  private lockedError(until: Date) {
    const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
    return new HttpException(
      `Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
