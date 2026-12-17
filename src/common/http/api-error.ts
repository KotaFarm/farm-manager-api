import { HttpException } from '@nestjs/common';

/**
 * Every error answer has one shape:
 *
 *   { statusCode, error: { code, message, details? }, requestId? }
 *
 * `message` is always one readable string (people see it); `code` is a
 * stable machine-readable name clients branch on instead of the wording;
 * `details` lists each validation problem. `requestId` matches the Vercel
 * request id in logs and Sentry.
 */
export interface ApiErrorBody {
  statusCode: number;
  error: { code: string; message: string; details?: string[] };
  requestId?: string;
}

/** Codes for a specific situation. Anything else gets its status's default. */
export const ERROR_CODES = {
  /** The caller's role lacks the ability. */
  ROLE_CANT: 'ROLE_CANT',
  /** Only Google sign-ins (members) may do this, not worker logins. */
  MEMBERS_ONLY: 'MEMBERS_ONLY',
  /** A worker may change only their own entries, for 24 hours. */
  NOT_YOURS: 'NOT_YOURS',
  /** Token expired or revoked: sign in again. */
  LOGIN_EXPIRED: 'LOGIN_EXPIRED',
  /** The member is in several farms and sent no X-Farm-Id. */
  PICK_FARM: 'PICK_FARM',
  /** X-Farm-Id names a farm the caller isn't in. */
  NOT_FARM_MEMBER: 'NOT_FARM_MEMBER',
  /** The signed-in person is in no farm. */
  NO_FARM: 'NO_FARM',
  UNKNOWN_FARM_CODE: 'UNKNOWN_FARM_CODE',
  UNKNOWN_WORKER: 'UNKNOWN_WORKER',
  NO_PIN: 'NO_PIN',
  WRONG_PIN: 'WRONG_PIN',
  PIN_LOCKED: 'PIN_LOCKED',
  /** A retry's clientId names an entry someone else saved. */
  CLIENT_ID_TAKEN: 'CLIENT_ID_TAKEN',
  /** PATCH with If-Match: the record changed since that version. */
  EDIT_CONFLICT: 'EDIT_CONFLICT',
  /** 426: the app is older than MIN_APP_VERSION; it must be updated. */
  APP_TOO_OLD: 'APP_TOO_OLD',
  /** 401 on the public API: the X-Api-Key is unknown, revoked or for another farm. */
  BAD_API_KEY: 'BAD_API_KEY',
  /** An Owner's "View as" preview login: it can look but never save. */
  PREVIEW_ONLY: 'PREVIEW_ONLY',
  /** Claude's help on forms (harvest photo → form) is off for this farm. */
  ASSIST_OFF: 'ASSIST_OFF',
  /** 429: that help used this month's budget or the person's daily limit. */
  ASSIST_LIMIT: 'ASSIST_LIMIT',
  /** 403: the farm's videos and voice notes used this month's space (VIDEO_MONTHLY_MB); photos still go. */
  VIDEO_LIMIT: 'VIDEO_LIMIT',
  /** 503: copying photos to Google Drive isn't set up (DRIVE_COPY_URL / DRIVE_COPY_SECRET). */
  DRIVE_OFF: 'DRIVE_OFF',
  /** 503: sign-in codes by SMS aren't set up (FIREBASE_PROJECT_ID). */
  SMS_OFF: 'SMS_OFF',
  /** 400: the worker has no mobile number saved. */
  NO_PHONE: 'NO_PHONE',
  /** 400: signing in without a farm code, the worker must type their mobile number to get a code by SMS. */
  TYPE_PHONE: 'TYPE_PHONE',
  /** 400: the typed mobile number isn't the one saved for this worker. */
  WRONG_PHONE: 'WRONG_PHONE',
  /** 429: too many codes asked for (per worker, per farm or this month). */
  CODE_LIMIT: 'CODE_LIMIT',
  /** 401: no code was asked for in the last 10 minutes, or it was used: ask for a new one. */
  CODE_EXPIRED: 'CODE_EXPIRED',
  /** 401: the phone sign-in token is invalid, too old, or for another number. */
  BAD_PHONE_TOKEN: 'BAD_PHONE_TOKEN',
  /** 429: the farm made this week's shareable harvest reports (HARVEST_SHARE_PER_WEEK, default 10); more from Monday. */
  REPORT_LIMIT: 'REPORT_LIMIT',
  /** 400: no harvests between the report's days. */
  NO_HARVESTS: 'NO_HARVESTS',
  /** 403: only worker (PIN) logins register a phone for the weekly message; members use /push-devices. */
  WORKERS_ONLY: 'WORKERS_ONLY',
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

/** The default code for a status with no specific one. */
export function defaultCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 412:
      return 'PRECONDITION_FAILED';
    case 413:
      return 'TOO_LARGE';
    case 426:
      return 'UPGRADE_REQUIRED';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL' : 'ERROR';
  }
}

/** An exception carrying a specific code: `throw coded(UnauthorizedException, 'NO_PIN', '…')`. */
export function coded<E extends HttpException>(
  Exception: new (response: object) => E,
  code: ErrorCode,
  message: string,
): E {
  return new Exception({ code, message });
}

/** Same as `coded` for any status (e.g. 429 for a PIN lock). */
export function codedStatus(status: number, code: ErrorCode, message: string): HttpException {
  return new HttpException({ code, message }, status);
}

/** Builds the one error shape from whatever an exception carried. */
export function errorBody(status: number, response: unknown, requestId?: string): ApiErrorBody {
  let code = defaultCode(status);
  let message = status >= 500 ? 'Internal server error' : 'Something went wrong';
  let details: string[] | undefined;

  if (typeof response === 'string') {
    message = response;
  } else if (response && typeof response === 'object') {
    const r = response as { code?: unknown; message?: unknown };
    if (Array.isArray(r.message)) {
      // ValidationPipe: one entry per problem.
      details = r.message.map(String);
      message = details.join(', ');
      if (status === 400) code = 'VALIDATION';
    } else if (typeof r.message === 'string') {
      message = r.message;
    }
    if (typeof r.code === 'string') code = r.code;
  }

  const body: ApiErrorBody = { statusCode: status, error: details ? { code, message, details } : { code, message } };
  if (requestId) body.requestId = requestId;
  return body;
}

/** Vercel's id for the request (also in its logs), else Fastify's own. */
export function requestIdOf(req: { id?: unknown; headers?: Record<string, unknown> } | undefined): string | undefined {
  const vercel = req?.headers?.['x-vercel-id'];
  if (typeof vercel === 'string' && vercel) return vercel;
  return typeof req?.id === 'string' && req.id ? req.id : undefined;
}
