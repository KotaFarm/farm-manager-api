import { round2 } from './harvest.view';

/**
 * Best months per crop (Gagan, Dec 2026: "make it clickable per crop so we
 * know which months are most productive"). The database adds up kilograms
 * per crop, year and calendar month (`HarvestsRepository.monthGroups`);
 * this turns those rows into twelve months per crop and picks the best.
 */

/** A month is "best" when it gave at least this share of the crop's top month. */
export const BEST_SHARE = 0.5;
/** At most this many best months per crop. */
export const BEST_MAX = 3;

export interface MonthGroupRow {
  cropId: string;
  name: string;
  localName: string | null;
  year: number;
  month: number;
  weightKg: number;
  count: number;
}

export interface CropMonth {
  /** 1 = January … 12 = December. */
  month: number;
  weightKg: number;
  count: number;
  /** Kilograms in that month of each year that had any, oldest year first. */
  years: { year: number; weightKg: number }[];
}

export interface CropMonths {
  cropId: string;
  name: string;
  localName: string | null;
  weightKg: number;
  count: number;
  /** Always twelve, January first; months with no harvest are 0. */
  months: CropMonth[];
  /** Best months (1-12), the biggest first: at least `BEST_SHARE` of the top month, at most `BEST_MAX`. */
  best: number[];
}

export interface HarvestMonths {
  /** The first month with any harvest (`YYYY-MM`), so the app can say months before it weren't recorded. Null with no harvests. */
  since: string | null;
  /** Years with any harvest, oldest first. */
  years: number[];
  /** Crops with any harvest, the most kilograms first. */
  crops: CropMonths[];
}

/** Months that gave at least `BEST_SHARE` of the top month, biggest first (ties: earlier month first). */
export function bestMonths(months: { month: number; weightKg: number }[]): number[] {
  const top = Math.max(0, ...months.map((m) => m.weightKg));
  if (top <= 0) return [];
  return months
    .filter((m) => m.weightKg > 0 && m.weightKg >= top * BEST_SHARE)
    .sort((a, b) => b.weightKg - a.weightKg || a.month - b.month)
    .slice(0, BEST_MAX)
    .map((m) => m.month);
}

export function toHarvestMonths(rows: MonthGroupRow[]): HarvestMonths {
  const crops = new Map<string, { cropId: string; name: string; localName: string | null; months: CropMonth[] }>();
  const years = new Set<number>();
  let since: string | null = null;
  for (const r of rows) {
    const kg = Number(r.weightKg);
    const year = Number(r.year);
    const month = Number(r.month);
    years.add(year);
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    if (since === null || ym < since) since = ym;
    let crop = crops.get(r.cropId);
    if (!crop) {
      crop = {
        cropId: r.cropId,
        name: r.name,
        localName: r.localName,
        months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, weightKg: 0, count: 0, years: [] })),
      };
      crops.set(r.cropId, crop);
    }
    const m = crop.months[month - 1];
    m.weightKg += kg;
    m.count += Number(r.count);
    m.years.push({ year, weightKg: round2(kg) });
  }
  return {
    since,
    years: [...years].sort((a, b) => a - b),
    crops: [...crops.values()]
      .map((c) => {
        const months = c.months.map((m) => ({
          ...m,
          weightKg: round2(m.weightKg),
          years: m.years.sort((a, b) => a.year - b.year),
        }));
        return {
          ...c,
          weightKg: round2(months.reduce((s, m) => s + m.weightKg, 0)),
          count: months.reduce((s, m) => s + m.count, 0),
          months,
          best: bestMonths(months),
        };
      })
      .sort((a, b) => b.weightKg - a.weightKg || a.name.localeCompare(b.name)),
  };
}
