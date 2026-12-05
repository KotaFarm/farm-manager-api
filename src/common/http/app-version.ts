import { errorBody, requestIdOf } from './api-error';

/**
 * The app says which version it is (`X-App-Version`, e.g. 1.4.0, and
 * `X-App-Platform`: ios, android or web) on every call. When a change
 * would break older apps, set `MIN_APP_VERSION` on the API: calls from an
 * older app then get 426 `APP_TOO_OLD` with a message asking to update,
 * instead of failing in some confusing way. Calls without the header
 * (older apps before this, scripts, partners) are never refused.
 */
export const APP_VERSION_HEADER = 'x-app-version';
export const APP_PLATFORM_HEADER = 'x-app-platform';

export const APP_TOO_OLD_MESSAGE = 'This version of the app is too old. Please update it to keep working.';

/** "1.4.0" → [1, 4, 0]; anything else → undefined. */
export function parseVersion(v: string | undefined): number[] | undefined {
  const m = /^(\d{1,6})(?:\.(\d{1,6}))?(?:\.(\d{1,6}))?(?:[-+].*)?$/.exec(v?.trim() ?? '');
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : undefined;
}

/** True when `version` is a readable version below `min`. */
export function isOlder(version: string | undefined, min: string | undefined): boolean {
  const a = parseVersion(version);
  const b = parseVersion(min);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

interface Req {
  url: string;
  method: string;
  headers: Record<string, string | string[] | undefined>;
}
interface Reply {
  code(status: number): Reply;
  send(body: unknown): Reply;
}

/** Refuses calls from apps older than MIN_APP_VERSION (read per call, so a settings change needs no code). */
export function createAppVersionHook(env: NodeJS.ProcessEnv = process.env) {
  return async function appVersionHook(req: Req, reply: Reply): Promise<Reply | undefined> {
    if (req.method === 'OPTIONS') return undefined;
    const sent = req.headers[APP_VERSION_HEADER];
    if (!isOlder(Array.isArray(sent) ? sent[0] : sent, env.MIN_APP_VERSION)) return undefined;
    return reply.code(426).send(errorBody(426, { code: 'APP_TOO_OLD', message: APP_TOO_OLD_MESSAGE }, requestIdOf(req)));
  };
}
