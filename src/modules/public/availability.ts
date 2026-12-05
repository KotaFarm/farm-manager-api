import type { CropCategory, StockOverride } from '@prisma/client';

/*
 * Stock on the public website, worked out from harvests and sales.
 *
 * Why not "harvested minus sold" over all time: produce is eaten, gifted or
 * spoils without a sale being recorded, so the balance only grows and every
 * crop would look permanently in stock. Instead each crop is counted over a
 * rolling window the length of its shelf life:
 *
 *   sellable  = harvested in window × (1 − HOME_RESERVE)
 *   remaining = sellable − sold in (window + SALE_GRACE_DAYS)
 *   AVAILABLE   remaining ≥ LOW_STOCK_KG
 *   LOW         remaining > 0
 *   UNAVAILABLE otherwise
 *
 * The sales window runs a little longer because a sale can draw on produce
 * picked just before the window opened. The owner's manual override
 * (`crops.stock_override`) wins over all of this.
 */

/** Share of each harvest kept for the household rather than sold. */
export const HOME_RESERVE = 0.2;
/** Below this many kilograms left, a crop shows as "low". */
export const LOW_STOCK_KG = 1;
/** The sales window is the shelf life plus this many days. */
export const SALE_GRACE_DAYS = 3;

export type StockStatus = 'AVAILABLE' | 'LOW' | 'UNAVAILABLE';

/**
 * Common-sense shelf lives (days a picking stays sellable) when the owner
 * hasn't set one. Checked in order against the lower-case crop name, so the
 * dried / stored forms come before the fresh ones ("methi seeds" before
 * "methi").
 */
const SHELF_BY_NAME: [RegExp, number][] = [
  [/\b(seeds?|dal|chana|gram|wheat|rice|bajra|jowar|millets?|moong|urad|masoor|rajma|lobia|mustard|sarson|til|sesame|dried|dry|peanuts?|groundnuts?)\b/, 180],
  [/\b(garlic|onions?|potato(es)?|pumpkins?|kaddu|sweet potato(es)?|shakarkand|ginger|turmeric|haldi|yam|jimikand|arbi|taro)\b/, 30],
  [/\b(lemons?|nimbu|limes?|pomegranates?|anar)\b/, 14],
  [/\b(cabbage|beetroot|carrots?|gajar|radish|mooli|turnips?|shalgam|cauliflower|gobhi|amla)\b/, 7],
  [/\b(palak|spinach|methi|fenugreek|coriander|dhaniya|mint|pudina|lettuce|amaranth|chaulai|bathua|spring onions?|curry leaf|greens|saag|sag|leaves|corn|maize|bhutta)\b/, 3],
  [/\b(guava|amrood|bananas?|kela|papaya|mangoe?s?|aam|jamun|mulberry|ber|cucumbers?|kheera)\b/, 4],
  [/\b(chill?i(es)?|mirchi?)\b/, 5],
];

const SHELF_BY_CATEGORY: Record<CropCategory, number> = {
  VEGETABLE: 5,
  FRUIT: 5,
  GRAIN: 180,
  LEGUME: 5,
  HERB: 3,
  SPICE: 180,
  TREE: 5,
  OTHER: 5,
};

/** The crop's shelf life: the owner's, else a common-sense one by name, else by category. */
export function shelfLifeDays(crop: { name: string; category: CropCategory; shelfLifeDays: number | null }): number {
  if (crop.shelfLifeDays) return crop.shelfLifeDays;
  const name = crop.name.toLowerCase();
  for (const [re, days] of SHELF_BY_NAME) if (re.test(name)) return days;
  return SHELF_BY_CATEGORY[crop.category];
}

/** Status from the window's kilograms, unless the owner set it by hand. */
export function stockStatus(harvestedKg: number, soldKg: number, override: StockOverride | null): StockStatus {
  if (override === 'AVAILABLE') return 'AVAILABLE';
  if (override === 'OUT_OF_STOCK') return 'UNAVAILABLE';
  const remaining = harvestedKg * (1 - HOME_RESERVE) - soldKg;
  if (remaining >= LOW_STOCK_KG) return 'AVAILABLE';
  return remaining > 0 ? 'LOW' : 'UNAVAILABLE';
}

/** The farm's own calendar day (YYYY-MM-DD) in its time zone. */
export function farmToday(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
