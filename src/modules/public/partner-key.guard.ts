import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { coded } from '../../common/http/api-error';
import { runLater } from '../notifications/background';
import { PublicRepository } from './public.repository';

/** sha256 hex of a partner key: what `partner_keys.key_hash` keeps. */
export function hashPartnerKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** How long a looked-up key (or "no such key") is remembered per server copy. */
export const KEY_CACHE_MS = 5 * 60 * 1000;
/** `last_used_at` is written at most this often per key. */
export const TOUCH_EVERY_MS = 60 * 60 * 1000;
const MAX_CACHED = 1000;

export const BAD_API_KEY_MESSAGE = 'This API key is not valid for this farm. Leave X-Api-Key out to read without one.';

type Found = Awaited<ReturnType<PublicRepository['findPartnerKey']>>;

/**
 * Partner keys on the public API (`X-Api-Key`). Optional: without the
 * header nothing changes. With it, the key must exist, not be revoked and
 * belong to the farm in the URL, else 401 BAD_API_KEY. A good key gets its
 * own rate limit (see rate-limit.ts) and a last-used time. Keys never
 * unlock more data.
 */
@Injectable()
export class PartnerKeyGuard implements CanActivate {
  private readonly cache = new Map<string, { key: Found; until: number }>();

  /** The clock (tests replace it). */
  now: () => number = Date.now;

  constructor(private readonly repo: PublicRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, unknown>; params?: { slug?: string } }>();
    const raw = req.headers['x-api-key'];
    const sent = (Array.isArray(raw) ? raw[0] : raw) as string | undefined;
    if (!sent) return true;
    const key = await this.lookup(hashPartnerKey(sent));
    if (!key || key.revokedAt || key.farm.slug !== req.params?.slug) {
      throw coded(UnauthorizedException, 'BAD_API_KEY', BAD_API_KEY_MESSAGE);
    }
    const t = this.now();
    if (!key.lastUsedAt || t - key.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      key.lastUsedAt = new Date(t);
      const { id } = key;
      runLater(() => this.repo.touchPartnerKey(id, new Date(t)));
    }
    return true;
  }

  private async lookup(hash: string): Promise<Found> {
    const t = this.now();
    const hit = this.cache.get(hash);
    if (hit && hit.until > t) return hit.key;
    if (this.cache.size >= MAX_CACHED) this.cache.clear();
    const key = await this.repo.findPartnerKey(hash);
    this.cache.set(hash, { key, until: t + KEY_CACHE_MS });
    return key;
  }
}
