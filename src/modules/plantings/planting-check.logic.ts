/**
 * Today's planting checks (Gagan, Dec 2026: plantings change every season,
 * and managers forget to log a sowing or to mark one finished). The API
 * decides; the app only shows them with one tap to act.
 *
 * - **Not logged:** a crop harvested in the last `UNLOGGED_DAYS` that no
 *   planting covers (none growing, and none sown before its last harvest
 *   and finished after it).
 * - **Still growing?** a growing planting whose crop has had harvests since
 *   it was sown but none for `HARVEST_GAP_DAYS`, or no harvest at all
 *   `NO_HARVEST_DAYS` after sowing. Harvests come in many pickings, so a
 *   planting stays quiet as long as pickings continue. Answering "Still
 *   growing" quiets it for `STILL_GROWING_QUIET_DAYS`.
 *
 * Tree crops (category `TREE`, or any crop with tagged trees such as guava)
 * are never asked about: trees have their own checks.
 */

/** Pickings of gourds, okra and brinjal come every few days; greens like coriander every 2-3 weeks. */
export const HARVEST_GAP_DAYS = 28;
/** A planting never harvested is asked about once it is this old (slow crops, fodder). */
export const NO_HARVEST_DAYS = 150;
/** "Still growing" keeps a planting off the check for this long. */
export const STILL_GROWING_QUIET_DAYS = 30;
/** A crop harvested this recently with no planting is "not logged". */
export const UNLOGGED_DAYS = 30;

const DAY_MS = 86_400_000;

/** Whole days from a to b (ISO days). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
}

/** An ISO day back from `day`. */
export function daysBefore(day: string, n: number): string {
  return new Date(Date.parse(day) - n * DAY_MS).toISOString().slice(0, 10);
}

/** A database date (UTC midnight) as an ISO day; null stays null. */
export function isoDay(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export interface CropRef {
  id: bigint;
  name: string;
  localName: string | null;
}

/** A growing planting with what the check needs (from the repository). */
export interface GrowingPlanting {
  id: bigint;
  crop: CropRef;
  zone: { id: bigint; name: string } | null;
  sowDate: string;
  /** Latest harvest of its crop on or after the sow date. */
  lastHarvest: string | null;
  growingCheckedOn: string | null;
  treeCrop: boolean;
}

/** A crop harvested recently, and whether a planting covers it. */
export interface HarvestedCrop {
  crop: CropRef;
  lastHarvest: string;
  covered: boolean;
  treeCrop: boolean;
}

export type CheckReason = 'HARVESTS_STOPPED' | 'NO_HARVEST';

export interface PlantingCheck {
  id: bigint;
  crop: CropRef;
  zone: { id: bigint; name: string } | null;
  sowDate: string;
  lastHarvest: string | null;
  reason: CheckReason;
}

export interface PlantingNudges {
  /** Crops harvested lately with no planting logged, latest harvest first. */
  unlogged: { crop: CropRef; lastHarvest: string }[];
  /** Growing plantings that may be finished, the longest quiet first. */
  check: PlantingCheck[];
}

/** Why a growing planting should be checked today, or null. */
export function checkReason(p: GrowingPlanting, today: string): CheckReason | null {
  if (p.treeCrop) return null;
  if (p.growingCheckedOn && daysBetween(p.growingCheckedOn, today) < STILL_GROWING_QUIET_DAYS) return null;
  if (p.lastHarvest) return daysBetween(p.lastHarvest, today) >= HARVEST_GAP_DAYS ? 'HARVESTS_STOPPED' : null;
  return daysBetween(p.sowDate, today) >= NO_HARVEST_DAYS ? 'NO_HARVEST' : null;
}

export function plantingNudges(growing: GrowingPlanting[], harvested: HarvestedCrop[], today: string): PlantingNudges {
  const check: PlantingCheck[] = [];
  for (const p of growing) {
    const reason = checkReason(p, today);
    if (reason) check.push({ id: p.id, crop: p.crop, zone: p.zone, sowDate: p.sowDate, lastHarvest: p.lastHarvest, reason });
  }
  // The longest quiet first: by last harvest, else sow date.
  check.sort((a, b) => (a.lastHarvest ?? a.sowDate).localeCompare(b.lastHarvest ?? b.sowDate) || a.crop.name.localeCompare(b.crop.name));
  const unlogged = harvested
    .filter((h) => !h.covered && !h.treeCrop && daysBetween(h.lastHarvest, today) <= UNLOGGED_DAYS)
    .map((h) => ({ crop: h.crop, lastHarvest: h.lastHarvest }))
    .sort((a, b) => b.lastHarvest.localeCompare(a.lastHarvest) || a.crop.name.localeCompare(b.crop.name));
  return { unlogged, check };
}
