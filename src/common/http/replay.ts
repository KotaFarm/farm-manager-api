import { CallHandler, ConflictException, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import type { Principal } from '../auth/principal';
import { coded } from './api-error';

/**
 * Offline retries: a create whose `clientId` is already saved answers the
 * saved row instead of saving twice (architecture rule "offline-safe
 * writes"). Those answers are marked with `replayed(view)`, and
 * `ReplayHeaderInterceptor` adds `Idempotent-Replayed: true` to them, so a
 * client can tell "saved now" from "already saved earlier".
 */
const replays = new WeakSet<object>();

export const REPLAY_HEADER = 'Idempotent-Replayed';

export function replayed<T extends object>(view: T): T {
  replays.add(view);
  return view;
}

export function isReplayed(value: unknown): boolean {
  return typeof value === 'object' && value !== null && replays.has(value);
}

/**
 * A worker's retry may only replay their own entry: a clientId that names
 * someone else's saved row is refused (409) instead of showing it to them.
 */
export function assertOwnReplay(principal: Principal, row: { workerId: string | null }): void {
  if (principal.kind === 'worker' && row.workerId !== principal.workerId) {
    throw coded(ConflictException, 'CLIENT_ID_TAKEN', 'This entry was already saved by someone else. Save it again as a new entry.');
  }
}

@Injectable()
export class ReplayHeaderInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data: unknown) => {
        if (isReplayed(data)) context.switchToHttp().getResponse<{ header(n: string, v: string): unknown }>().header(REPLAY_HEADER, 'true');
        return data;
      }),
    );
  }
}
