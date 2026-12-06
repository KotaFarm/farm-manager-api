/**
 * Settings for Claude's help on forms (harvest photo → form). Off unless
 * ANTHROPIC_API_KEY is set and the farm is named, so a deploy without them
 * never calls Claude.
 *
 *   ASSIST_FARMS        farm slugs, comma-separated; unset = the farms in
 *                       FARM_HEALTH_FARMS (same key, same farms); "" = off
 *   ASSIST_MODEL        default claude-sonnet-5-5
 *   ASSIST_MONTHLY_USD  hard spend cap per calendar month, all farms (default 3)
 *   ASSIST_PER_DAY      requests per person per day (default 60)
 *   ASSIST_PER_MINUTE   requests per person per minute (default 6)
 *   ASSIST_FARM_PER_DAY requests per farm per day, everyone together (default 200)
 * All of them also stop at the overall cap on Claude (AI_MONTHLY_USD,
 * src/common/ai/ai-spend.ts).
 */
export interface AssistConfig {
  farms: string[];
  model: string;
  monthlyUsd: number;
  perDay: number;
  perMinute: number;
  farmPerDay: number;
}

export const ASSIST_DEFAULT_MODEL = 'claude-sonnet-5-5';

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Null when it is off (no farms named or no API key). */
export function assistConfig(env: NodeJS.ProcessEnv = process.env): AssistConfig | null {
  const farms = (env.ASSIST_FARMS ?? env.FARM_HEALTH_FARMS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!farms.length || !env.ANTHROPIC_API_KEY) return null;
  return {
    farms,
    model: env.ASSIST_MODEL || ASSIST_DEFAULT_MODEL,
    monthlyUsd: num(env.ASSIST_MONTHLY_USD, 3),
    perDay: Math.floor(num(env.ASSIST_PER_DAY, 60)),
    perMinute: Math.floor(num(env.ASSIST_PER_MINUTE, 6)),
    farmPerDay: Math.floor(num(env.ASSIST_FARM_PER_DAY, 200)),
  };
}
