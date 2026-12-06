import { Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Sign-in codes by SMS (Gagan, Dec 2026) are sent and checked by Firebase
 * Phone Auth (Google Identity Platform): Google texts the code from its own
 * registered sender (no DLT registration of ours in India). After the worker
 * types the code, the app holds a Firebase ID token whose `phone_number`
 * Google has verified; this checks that token. `FIREBASE_PROJECT_ID` (a
 * public value) turns it on; unset = off.
 */

/** Google's keys for Firebase ID tokens. */
export const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** A code typed longer ago than this doesn't sign anyone in. */
export const MAX_CODE_AGE_SECONDS = 10 * 60;

export function firebaseProjectId(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.FIREBASE_PROJECT_ID?.trim() || null;
}

/** The token isn't a fresh, verified phone sign-in for this project. */
export class PhoneTokenError extends Error {}

@Injectable()
export class FirebasePhone {
  private keys: JWTVerifyGetKey | null = null;

  /** Whether phone codes are set up at all. */
  enabled(): boolean {
    return firebaseProjectId() !== null;
  }

  /** The phone number (E.164) Google verified in this ID token, or PhoneTokenError. */
  async verifiedPhone(idToken: string): Promise<string> {
    const project = firebaseProjectId();
    if (!project) throw new PhoneTokenError('Phone codes are not set up');
    this.keys ??= createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(idToken, this.keys, {
        issuer: `https://securetoken.google.com/${project}`,
        audience: project,
        algorithms: ['RS256'],
      }));
    } catch {
      throw new PhoneTokenError('Invalid or expired token');
    }
    const provider = (payload.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider;
    const phone = payload.phone_number;
    const authTime = Number(payload.auth_time);
    if (provider !== 'phone' || typeof phone !== 'string' || !phone) throw new PhoneTokenError('Not a phone sign-in');
    if (!(authTime > Date.now() / 1000 - MAX_CODE_AGE_SECONDS)) throw new PhoneTokenError('Code typed too long ago');
    return phone;
  }
}
