/**
 * Which web pages may call the API from a browser. CORS_ORIGIN (comma-
 * separated) wins. Without it, production allows only the worker app's own
 * address (and other kovana-farm-app*.vercel.app copies, e.g. staging);
 * local development allows any page. Phone apps send no Origin, so this
 * never affects them. Every call still needs a login.
 */
export const APP_ORIGIN = /^https:\/\/kovana-farm-app(-[a-z0-9-]+)?\.vercel\.app$/;

export function corsOrigin(env: NodeJS.ProcessEnv = process.env): true | (string | RegExp)[] {
  const listed = env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean);
  if (listed?.length) return listed;
  return isProduction(env) ? [APP_ORIGIN] : true;
}

/** Running as a deployed API (Vercel production, or NODE_ENV=production). */
export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production';
}
