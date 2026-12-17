/**
 * Price per kg by month for each crop (Gagan, Dec 2026: "track market price
 * per kg for each crop to keep track which season gives good price"; he
 * chose the Best months layout). The farm's own sales: rupees ÷ kilograms
 * of the sales that have both, added up by the database per crop, year and
 * calendar month (`SalesRepository.priceGroups`). This turns those rows into
 * twelve months per crop and picks the months that paid best. Prices only:
 * never spending or profit (Gagan: managers don't see expenses next to
 * sales).
 */

/** A month with less than this many kilograms sold is `thin`: one small sale can make it look best. */
export const THIN_KG = 1;
/** A month is "best" when its price is at least this share of the crop's top month. */
export const BEST_SHARE = 0.9;
/** At most this many best months per crop. */
export const BEST_MAX = 3;

export interface PriceGroupRow {
  cropId: string;
  name: string;
  localName: string | null;
  year: number;
  month: number;
  amountInr: number;
  kg: number;
  count: number;
  /** Lowest and highest price per kg of one sale in that month. */
  low: number;
  high: number;
}

export interface MonthPrice {
  /** 1 = January … 12 = December. */
  month: number;
  /** Rupees ÷ kilograms of that month in every year; null with no sales. */
  perKg: number | null;
  kg: number;
  count: number;
  /** Lowest and highest price per kg of one sale; null with no sales. */
  low: number | null;
  high: number | null;
  /** Less than `THIN_KG` sold (but some): the app draws it faint and it is never a best month. */
  thin: boolean;
  /** Price in that month of each year that had sales, oldest year first. */
  years: { year: number; perKg: number }[];
}

export interface CropPrices {
  cropId: string;
  name: string;
  localName: string | null;
  /** All time: rupees ÷ kilograms. */
  perKg: number;
  kg: number;
  count: number;
  /** Always twelve, January first. */
  months: MonthPrice[];
  /** Months (1-12) that paid best, the highest first: not thin, at least `BEST_SHARE` of the top month, at most `BEST_MAX`. */
  best: number[];
}

export interface SalePrices {
  /** The first month with a sale that has kilograms (`YYYY-MM`), so the app can say months before it weren't recorded; null with none. */
  since: string | null;
  /** Years with such sales, oldest first. */
  years: number[];
  /** Crops with any such sale, the most kilograms first. */
  crops: CropPrices[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Months that paid best: not thin, at least `BEST_SHARE` of the top, highest first (ties: earlier month), at most `BEST_MAX`. */
export function bestPriceMonths(months: Pick<MonthPrice, 'month' | 'perKg' | 'thin'>[]): number[] {
  const priced = months.filter((m): m is typeof m & { perKg: number } => m.perKg !== null && !m.thin);
  const top = Math.max(0, ...priced.map((m) => m.perKg));
  if (top <= 0) return [];
  return priced
    .filter((m) => m.perKg >= top * BEST_SHARE)
    .sort((a, b) => b.perKg - a.perKg || a.month - b.month)
    .slice(0, BEST_MAX)
    .map((m) => m.month);
}

export function toSalePrices(rows: PriceGroupRow[]): SalePrices {
  type Month = { amount: number; kg: number; count: number; low: number | null; high: number | null; years: { year: number; perKg: number }[] };
  const crops = new Map<string, { cropId: string; name: string; localName: string | null; months: Month[] }>();
  const years = new Set<number>();
  let since: string | null = null;
  for (const r of rows) {
    const amount = Number(r.amountInr);
    const kg = Number(r.kg);
    const year = Number(r.year);
    const month = Number(r.month);
    years.add(year);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (since === null || key < since) since = key;
    let c = crops.get(r.cropId);
    if (!c) {
      c = {
        cropId: r.cropId,
        name: r.name,
        localName: r.localName,
        months: Array.from({ length: 12 }, () => ({ amount: 0, kg: 0, count: 0, low: null, high: null, years: [] })),
      };
      crops.set(r.cropId, c);
    }
    const m = c.months[month - 1];
    m.amount += amount;
    m.kg += kg;
    m.count += Number(r.count);
    m.low = Math.min(m.low ?? Infinity, Number(r.low));
    m.high = Math.max(m.high ?? -Infinity, Number(r.high));
    m.years.push({ year, perKg: round2(amount / kg) });
  }
  return {
    since,
    years: [...years].sort((a, b) => a - b),
    crops: [...crops.values()]
      .map((c) => {
        const months: MonthPrice[] = c.months.map((m, i) => ({
          month: i + 1,
          perKg: m.kg > 0 ? round2(m.amount / m.kg) : null,
          kg: round2(m.kg),
          count: m.count,
          low: m.low === null ? null : round2(m.low),
          high: m.high === null ? null : round2(m.high),
          thin: m.kg > 0 && m.kg < THIN_KG,
          years: m.years.sort((a, b) => a.year - b.year),
        }));
        const kg = c.months.reduce((s, m) => s + m.kg, 0);
        return {
          cropId: c.cropId,
          name: c.name,
          localName: c.localName,
          perKg: round2(c.months.reduce((s, m) => s + m.amount, 0) / kg),
          kg: round2(kg),
          count: months.reduce((s, m) => s + m.count, 0),
          months,
          best: bestPriceMonths(months),
        };
      })
      .sort((a, b) => b.kg - a.kg || a.name.localeCompare(b.name)),
  };
}
