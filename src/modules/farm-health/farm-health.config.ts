/**
 * Settings for the weekly farm health report. Everything is off unless
 * FARM_HEALTH_FARMS names a farm and ANTHROPIC_API_KEY is set, so a
 * deploy without them never calls Claude.
 *
 *   FARM_HEALTH_FARMS        farm slugs, comma-separated (e.g. "kovana"); empty = off
 *   ANTHROPIC_API_KEY        Claude API key (server only)
 *   FARM_HEALTH_MODEL        default claude-sonnet-5-5
 *   FARM_HEALTH_MONTHLY_USD  hard spend cap per calendar month, all farms (default 2)
 *   FARM_HEALTH_PER_GROUP    photos looked at per zone / crop / place per week (default 3)
 *   FARM_HEALTH_PER_WEEK     photos looked at per farm per week (default 30)
 *   FARM_HEALTH_API_ORIGIN   this API's public address, for the photo links
 *                            Claude opens (default: https://$VERCEL_PROJECT_PRODUCTION_URL)
 *   CRON_SECRET              Vercel sends it to the cron endpoint
 */
export interface FarmHealthConfig {
  farms: string[];
  model: string;
  monthlyUsd: number;
  perGroup: number;
  perWeek: number;
  apiOrigin: string | null;
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Null when the report is off (no farms named or no API key). */
export function farmHealthConfig(env: NodeJS.ProcessEnv = process.env): FarmHealthConfig | null {
  const farms = (env.FARM_HEALTH_FARMS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!farms.length || !env.ANTHROPIC_API_KEY) return null;
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  return {
    farms,
    model: env.FARM_HEALTH_MODEL || DEFAULT_MODEL,
    monthlyUsd: num(env.FARM_HEALTH_MONTHLY_USD, 2),
    perGroup: Math.floor(num(env.FARM_HEALTH_PER_GROUP, 3)),
    perWeek: Math.floor(num(env.FARM_HEALTH_PER_WEEK, 30)),
    apiOrigin: (env.FARM_HEALTH_API_ORIGIN || (host ? `https://${host}` : '')).replace(/\/+$/, '') || null,
  };
}
