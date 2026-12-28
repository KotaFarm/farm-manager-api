import { DEFAULT_MODEL } from '../farm-health/farm-health.config';

/**
 * Settings for Claude naming the crop in work photos. Off unless
 * ANTHROPIC_API_KEY is set and the farm is named.
 *
 *   PHOTO_LABEL_FARMS        farm slugs, comma-separated; unset = the farms in
 *                            ASSIST_FARMS, else FARM_HEALTH_FARMS; "" = off
 *   PHOTO_LABEL_MODEL        default claude-sonnet-5-5
 *   PHOTO_LABEL_MONTHLY_USD  hard spend cap per calendar month, all farms (default 2);
 *                            the overall cap (AI_MONTHLY_USD) holds too
 *   FARM_HEALTH_API_ORIGIN   this API's public address, for the photo links
 *                            Claude opens (default: https://$VERCEL_PROJECT_PRODUCTION_URL)
 */
export interface PhotoAiConfig {
  farms: string[];
  model: string;
  monthlyUsd: number;
  apiOrigin: string;
}

export const PHOTO_LABEL_DEFAULT_USD = 2;

/** Null when it is off (no farms, no API key, or no address for the photo links). */
export function photoAiConfig(env: NodeJS.ProcessEnv = process.env): PhotoAiConfig | null {
  const farms = (env.PHOTO_LABEL_FARMS ?? env.ASSIST_FARMS ?? env.FARM_HEALTH_FARMS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  const apiOrigin = (env.FARM_HEALTH_API_ORIGIN || (host ? `https://${host}` : '')).replace(/\/+$/, '');
  if (!farms.length || !env.ANTHROPIC_API_KEY || !apiOrigin) return null;
  const usd = Number(env.PHOTO_LABEL_MONTHLY_USD);
  return {
    farms,
    model: env.PHOTO_LABEL_MODEL || DEFAULT_MODEL,
    monthlyUsd: env.PHOTO_LABEL_MONTHLY_USD && Number.isFinite(usd) && usd >= 0 ? usd : PHOTO_LABEL_DEFAULT_USD,
    apiOrigin,
  };
}
