import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';

export interface AuthUser {
  id: string;
  email?: string;
  /** The name on the Google account (Supabase `user_metadata.full_name` / `name`), if any. */
  name?: string;
}

/** The person's name from Supabase's copy of their Google profile; undefined when there is none. */
export function googleName(payload: { user_metadata?: unknown }): string | undefined {
  const meta = (payload.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  const name = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  return name?.trim().slice(0, 60);
}

/**
 * Verifies the Supabase-issued (Google) JWT on every protected request.
 * This is the ONLY authentication boundary — the frontend is never trusted.
 *
 * Two verification paths, chosen by the token's algorithm:
 *  - Asymmetric (ES256/RS256): real Supabase logins. Verified against the
 *    project's public keys, fetched from SUPABASE_URL/auth/v1/.well-known/
 *    jwks.json (cached by jose). No shared secret needed.
 *  - HS256: local dev tokens (scripts/dev-token.mjs), verified with
 *    SUPABASE_JWT_SECRET. Also covers legacy Supabase projects. Only when
 *    that secret is set and at least MIN_HS256_SECRET characters: an empty
 *    key still "verifies" tokens anyone can sign, and until Dec 2026 the
 *    live API (which has no SUPABASE_JWT_SECRET; Supabase signs with ES256)
 *    accepted such forged tokens as any Google account.
 *
 * Only Google sign-ins are accepted. Every rule that lets someone in (the
 * invite list, a worker's Gmail) trusts the token's email, and only Google
 * has checked that the person owns it. An email + password account, if the
 * Supabase project ever allowed one, could claim anyone's address.
 */
export const GOOGLE_ONLY = 'Please sign in with Google';

/** HS256 tokens are refused unless SUPABASE_JWT_SECRET is at least this long. */
export const MIN_HS256_SECRET = 32;

/** Algorithms Supabase's own signing keys use (never HS256 on this path). */
const ASYMMETRIC = ['ES256', 'RS256', 'EdDSA'];

/** True when Supabase says this account signed in with Google. */
export function signedInWithGoogle(payload: { app_metadata?: unknown }): boolean {
  const meta = (payload.app_metadata ?? {}) as { provider?: unknown; providers?: unknown };
  return meta.provider === 'google' || (Array.isArray(meta.providers) && meta.providers.includes('google'));
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly secret = new TextEncoder().encode(
    process.env.SUPABASE_JWT_SECRET ?? '',
  );
  private readonly audience = process.env.SUPABASE_JWT_AUD ?? 'authenticated';
  private readonly jwks = process.env.SUPABASE_URL
    ? createRemoteJWKSet(
        new URL(`${process.env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`),
      )
    : null;

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.['authorization'] ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new UnauthorizedException('Missing bearer token');

    let payload: Record<string, unknown>;
    try {
      const { alg } = decodeProtectedHeader(token);
      if (alg === 'HS256' && this.secret.length < MIN_HS256_SECRET) throw new Error('HS256 is off');
      ({ payload } =
        alg === 'HS256'
          ? await jwtVerify(token, this.secret, { audience: this.audience, algorithms: ['HS256'] })
          : await jwtVerify(token, this.requireJwks(), {
              audience: this.audience,
              algorithms: ASYMMETRIC,
            }));
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (!signedInWithGoogle(payload)) throw new UnauthorizedException(GOOGLE_ONLY);
    req.user = {
      id: payload.sub as string,
      email: (payload as { email?: string }).email,
      name: googleName(payload),
    } satisfies AuthUser;
    return true;
  }

  private requireJwks() {
    if (!this.jwks) {
      throw new UnauthorizedException(
        'Server missing SUPABASE_URL — cannot verify Supabase tokens',
      );
    }
    return this.jwks;
  }
}
