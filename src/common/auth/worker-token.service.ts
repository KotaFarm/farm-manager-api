import {
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { SignJWT, decodeJwt, jwtVerify } from 'jose';
import { coded } from '../http/api-error';

export const WORKER_TOKEN_ISSUER = 'farm-manager-api';
export const WORKER_TOKEN_AUDIENCE = 'farm-worker';
/** An Owner's "View as" one member (e.g. one Manager): a read-only login as that person. */
export const MEMBER_PREVIEW_AUDIENCE = 'farm-member-preview';
const DEFAULT_TTL_DAYS = 30;
/** An Owner's "View as Worker" login lasts this long, then the preview ends. */
export const PREVIEW_TTL_MINUTES = 60;
/** What a preview login hears when it tries to save (people see it). */
export const PREVIEW_ONLY_MESSAGE = 'Preview only: nothing is saved while you view the app as someone else.';

export interface WorkerClaims {
  workerId: string;
  farmId: string;
  /** Must match workers.token_version, so a PIN change logs old phones out. */
  version: number;
  /**
   * An Owner previewing the app as this worker ("View as"): read-only, so
   * FarmAccessGuard refuses every change and nothing is saved as them.
   */
  preview: boolean;
}

export interface MemberPreviewClaims {
  /** The member being previewed (profiles.id). */
  userId: string;
  /** The one farm this preview is for. */
  farmId: string;
}

/**
 * Issues and checks the API's own login tokens for PIN-logged-in workers.
 * Members keep using Supabase (Google) tokens; the two never overlap
 * because worker tokens carry this API as their issuer.
 */
@Injectable()
export class WorkerTokenService {
  /** True if the token claims to be one of our worker logins (not yet verified). */
  isWorkerToken(token: string): boolean {
    return this.claimed(token) === WORKER_TOKEN_AUDIENCE;
  }

  /** True if the token claims to be one of our "View as" member previews (not yet verified). */
  isMemberPreviewToken(token: string): boolean {
    return this.claimed(token) === MEMBER_PREVIEW_AUDIENCE;
  }

  /** Our tokens' audience, or null for anything that isn't ours (a Supabase token, junk). */
  private claimed(token: string): string | null {
    try {
      const { iss, aud } = decodeJwt(token);
      if (iss !== WORKER_TOKEN_ISSUER) return null;
      // Worker logins signed before member previews existed carry this audience too.
      return aud === MEMBER_PREVIEW_AUDIENCE ? MEMBER_PREVIEW_AUDIENCE : WORKER_TOKEN_AUDIENCE;
    } catch {
      return null;
    }
  }

  /**
   * An Owner's "View as" one member of the farm (a specific Manager): a
   * read-only, one-hour login as that person on that farm. FarmAccessGuard
   * lets it GET/HEAD only; no other guard accepts it.
   */
  async signMemberPreview(member: { userId: string; farmId: string }): Promise<{ token: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MINUTES * 60 * 1000);
    const token = await new SignJWT({ farmId: member.farmId, preview: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(member.userId)
      .setIssuer(WORKER_TOKEN_ISSUER)
      .setAudience(MEMBER_PREVIEW_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.secret());
    return { token, expiresAt };
  }

  async verifyMemberPreview(token: string): Promise<MemberPreviewClaims> {
    const secret = this.secret();
    try {
      const { payload } = await jwtVerify(token, secret, {
        issuer: WORKER_TOKEN_ISSUER,
        audience: MEMBER_PREVIEW_AUDIENCE,
        algorithms: ['HS256'],
      });
      return { userId: String(payload.sub), farmId: String(payload.farmId) };
    } catch {
      throw coded(UnauthorizedException, 'LOGIN_EXPIRED', 'Preview ended. Open View as again.');
    }
  }

  async sign(
    worker: {
      id: string;
      farmId: string;
      tokenVersion: number;
    },
    options: { preview?: boolean } = {},
  ): Promise<{ token: string; expiresAt: Date }> {
    const ttlDays = Number(process.env.WORKER_TOKEN_TTL_DAYS) || DEFAULT_TTL_DAYS;
    const ttlMs = options.preview ? PREVIEW_TTL_MINUTES * 60 * 1000 : ttlDays * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);
    const claims = { farmId: worker.farmId, ver: worker.tokenVersion, ...(options.preview ? { preview: true } : {}) };
    const token = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(worker.id)
      .setIssuer(WORKER_TOKEN_ISSUER)
      .setAudience(WORKER_TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.secret());
    return { token, expiresAt };
  }

  async verify(token: string): Promise<WorkerClaims> {
    const secret = this.secret();
    try {
      const { payload } = await jwtVerify(token, secret, {
        issuer: WORKER_TOKEN_ISSUER,
        audience: WORKER_TOKEN_AUDIENCE,
        algorithms: ['HS256'],
      });
      return {
        workerId: String(payload.sub),
        farmId: String(payload.farmId),
        version: Number(payload.ver),
        preview: payload.preview === true,
      };
    } catch {
      throw coded(UnauthorizedException, 'LOGIN_EXPIRED', 'Login expired — please log in again');
    }
  }

  private secret(): Uint8Array {
    const value = process.env.WORKER_JWT_SECRET ?? '';
    if (value.length < 32) {
      throw new InternalServerErrorException(
        'Server missing WORKER_JWT_SECRET (at least 32 characters)',
      );
    }
    return new TextEncoder().encode(value);
  }
}
