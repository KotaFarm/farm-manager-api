import { todayISO } from './draft';
import { KEYS, load, save } from './storage';

/** One past crop choice: a saved harvest, or a pick made on this phone. */
export interface CropUse {
  cropId: string;
  /** ISO date (YYYY-MM-DD) of the harvest or pick. */
  date: string;
  /** The weight saved, when known: makes the crop's "usual" kg (`usualKg`). */
  kg?: number;
  /** Who saved it (another person's harvest), for the duplicate warning. */
  by?: string;
}

/** Crops offered under "Recent" at the top of the harvest form. */
export const SUGGEST_MAX = 6;
/** Picks kept on the phone. */
export const PICKS_KEPT = 40;

const DAY = 86_400_000;

/**
 * The crops most likely picked next: each past use counts, recent ones
 * count more (a use a week ago counts half of one today), so a crop picked
 * every day this week beats one picked often last month. Only ids in
 * `known` are returned (hidden or deleted crops drop out).
 */
export function suggestCrops(uses: CropUse[], known: Set<string>, today: string = todayISO(), max = SUGGEST_MAX): string[] {
  const now = Date.parse(`${today}T00:00:00Z`);
  const score = new Map<string, number>();
  const last = new Map<string, string>();
  for (const u of uses) {
    if (!known.has(u.cropId)) continue;
    const ago = Math.max(0, (now - Date.parse(`${u.date.slice(0, 10)}T00:00:00Z`)) / DAY) || 0;
    score.set(u.cropId, (score.get(u.cropId) ?? 0) + 1 / (1 + ago / 7));
    if (u.date > (last.get(u.cropId) ?? '')) last.set(u.cropId, u.date);
  }
  return [...score.keys()]
    .sort((a, b) => (score.get(b) as number) - (score.get(a) as number) || (last.get(b) as string).localeCompare(last.get(a) as string))
    .slice(0, max);
}

/**
 * The crops in the order the farm is picking them now: most harvests in
 * the last 30 days first (`recentHarvests` from `GET /crops`), the rest
 * keeping their A–Z order.
 */
export function byFarmUse<T extends { recentHarvests?: number }>(crops: T[]): T[] {
  return [...crops].sort((a, b) => (b.recentHarvests ?? 0) - (a.recentHarvests ?? 0));
}

/**
 * The "Recent" row: this phone's own picks first (`suggestCrops`), then
 * what the whole farm harvested lately, so a new worker or phone sees the
 * busy crops first too. No repeats, at most `max`.
 */
export function recentRow(own: string[], crops: { id: string; recentHarvests?: number }[], max = SUGGEST_MAX): string[] {
  const farm = byFarmUse(crops.filter((c) => (c.recentHarvests ?? 0) > 0)).map((c) => c.id);
  return [...new Set([...own, ...farm])].slice(0, max);
}

/**
 * Items whose names (e.g. English and local name) match what was typed:
 * names starting with it first, then names with a word starting with it,
 * then any match; ties keep the list's order. Case and extra spaces don't
 * matter. An empty search returns all.
 */
export function searchNames<T>(items: T[], query: string, names: (x: T) => (string | null | undefined)[]): T[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return items;
  const rank = (x: T) => {
    let best = 3;
    for (const n of names(x)) {
      const s = (n ?? '').toLowerCase();
      if (s.startsWith(q)) best = 0;
      else if (s.split(/[\s(/-]+/).some((w) => w.startsWith(q))) best = Math.min(best, 1);
      else if (s.includes(q)) best = Math.min(best, 2);
    }
    return best;
  };
  return items
    .map((x, i) => ({ x, i, r: rank(x) }))
    .filter((e) => e.r < 3)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((e) => e.x);
}

/** Crops matching a typed search, by English or local name. */
export function searchCrops<T extends { name: string; localName?: string | null }>(crops: T[], query: string): T[] {
  return searchNames(crops, query, (c) => [c.name, c.localName]);
}

/** This phone's recent crop picks (newest first), per farm or worker, kept with the saved reads (cleared on sign-out). */
export async function loadCropPicks(scope: string): Promise<CropUse[]> {
  return (await load<CropUse[]>(`${KEYS.reads}.cropPicks.${scope}`)) ?? [];
}

/** Remember a pick so the next harvest offers it first (never throws). */
export async function rememberCropPick(scope: string, use: CropUse): Promise<void> {
  try {
    const picks = await loadCropPicks(scope);
    await save(`${KEYS.reads}.cropPicks.${scope}`, [use, ...picks].slice(0, PICKS_KEPT));
  } catch {
    // Only a hint for next time: never block a save.
  }
}
