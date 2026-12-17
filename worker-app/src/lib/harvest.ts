import { bi } from './lang';
import { todayISO } from './draft';
import type { CreateHarvestPayload, Grade } from './types';

/** Rules for the Add Harvest form. Pure functions — no UI, no network. */

export const MAX_KG = 10000;

/** Grades, as AppSheet had them, with Hindi labels. */
export const GRADES: { value: Grade; en: string; hi: string }[] = [
  { value: 'HIGH', en: 'High', hi: 'बढ़िया' },
  { value: 'MEDIUM', en: 'Medium', hi: 'ठीक' },
  { value: 'LOW', en: 'Low', hi: 'कम' },
];

export function gradeLabel(grade: Grade | null): string | null {
  return GRADES.find((g) => g.value === grade)?.en ?? null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * What the worker typed → kilograms, or null if it isn't a usable number.
 * Accepts "2,5" as 2.5 (common on Indian keyboards).
 */
export function parseKg(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= MAX_KG ? round2(n) : null;
}

/** Keys of the on-screen kg pad (`KgPad`). */
export const KG_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;
export type KgKey = (typeof KG_KEYS)[number];

/**
 * One tap on the kg pad → the new text. At most one point and 2 decimals,
 * no leading zeros, never above MAX_KG (the tap is ignored).
 */
export function pressKg(text: string, key: KgKey): string {
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') return text.includes('.') ? text : `${text || '0'}.`;
  const decimals = text.split('.')[1];
  if (decimals !== undefined && decimals.length >= 2) return text;
  const next = text === '0' ? key : text + key;
  return Number(next) > MAX_KG ? text : next;
}

/** Without any history for the crop, more than this many kg asks "Sure?". */
export const BIG_KG = 50;
/** How many past weights of a crop make its "usual". */
export const USUAL_OF = 10;

/**
 * A crop's usual harvest: the median of its latest USUAL_OF weights
 * (newest first in `uses`; uses without kg are skipped), or null when
 * there are none.
 */
export function usualKg(uses: { cropId: string; kg?: number }[], cropId: string): number | null {
  const kgs = uses
    .filter((u) => u.cropId === cropId && typeof u.kg === 'number' && u.kg > 0)
    .slice(0, USUAL_OF)
    .map((u) => u.kg as number)
    .sort((a, b) => a - b);
  if (!kgs.length) return null;
  const mid = Math.floor(kgs.length / 2);
  return round2(kgs.length % 2 ? kgs[mid] : (kgs[mid - 1] + kgs[mid]) / 2);
}

/** Far more than usual (3× and 5 kg more), or above BIG_KG when nothing is usual yet. */
export function kgLooksHigh(kg: number, usual: number | null): boolean {
  return usual ? kg > Math.max(usual * 3, usual + 5) : kg > BIG_KG;
}

/** The warning under the weight (English · Hindi), or null when it looks normal. */
export function kgWarning(kg: number | null, usual: number | null): string | null {
  if (!kg || !kgLooksHigh(kg, usual)) return null;
  return usual
    ? bi(`Usually about ${formatKg(usual)}. ${formatKg(kg)} is a lot: check the scale.`, `आम तौर पर ${round2(usual)} किलो। तराज़ू फिर देखें।`)
    : bi(`${formatKg(kg)} is a lot: check the scale.`, 'बहुत ज़्यादा है। तराज़ू फिर देखें।');
}

/** "2.5 kg" — no trailing zeros. */
export function formatKg(kg: number): string {
  return `${round2(kg)} kg`;
}

/**
 * "91.7 kg": one decimal, for totals and list rows on owner screens (Gagan,
 * Dec 2026: "91.74 kg" was more than anyone reads). An opened harvest and
 * the forms keep `formatKg`'s two decimals, so nothing typed is hidden.
 */
export function formatKgShort(kg: number): string {
  return `${Math.round(kg * 10) / 10} kg`;
}

/** Yesterday on the farm (the day before `todayISO`), as YYYY-MM-DD. */
export function yesterdayISO(now: Date = new Date()): string {
  const d = new Date(`${todayISO(now)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Why the form can't be saved yet (English · Hindi), or null. */
export function harvestProblem(args: { cropId: string | null; kg: number | null }): string | null {
  if (!args.cropId) return bi('Pick the crop first', 'पहले फसल चुनें');
  if (!args.kg) return bi('Enter the weight', 'वज़न डालें');
  return null;
}

/** The API request for a finished harvest. */
export function buildHarvestPayload(args: {
  clientId: string;
  date: string;
  cropId: string;
  kg: number;
  grade: Grade | null;
  note: string;
}): CreateHarvestPayload {
  const note = args.note.trim();
  return {
    harvestDate: args.date,
    clientId: args.clientId,
    cropId: args.cropId,
    weightKg: args.kg,
    ...(args.grade ? { quality: args.grade } : {}),
    ...(note ? { notes: note } : {}),
  };
}

export type Period = 'month' | 'year' | 'all';

export const PERIODS: { value: Period; en: string }[] = [
  { value: 'month', en: 'This month' },
  { value: 'year', en: 'This year' },
  { value: 'all', en: 'All time' },
];

/** First day of the period (YYYY-MM-DD), or undefined for all time. */
export function periodStart(period: Period, now: Date = new Date()): string | undefined {
  const today = todayISO(now);
  if (period === 'month') return `${today.slice(0, 7)}-01`;
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  return undefined;
}

/** Two weights this close count as "the same harvest" (kg, or a share of the bigger one). */
export const TWIN_KG = 0.2;
export const TWIN_SHARE = 0.2;

/**
 * A harvest already on the phone that looks like the one about to be saved:
 * same crop, same farm day, about the same weight (within `TWIN_KG` or
 * `TWIN_SHARE`). `uses` are the phone's own saves (also those still waiting
 * for signal) and the harvests it has a copy of (the farm's, workers' too),
 * so this works offline. `by` says who saved it, when known.
 */
export function sameDayTwin<T extends { cropId: string; date: string; kg?: number; by?: string }>(uses: T[], h: { cropId: string; date: string; kg: number }): T | null {
  return (
    uses.find(
      (u) =>
        u.cropId === h.cropId &&
        u.date.slice(0, 10) === h.date &&
        typeof u.kg === 'number' &&
        Math.abs(u.kg - h.kg) <= Math.max(TWIN_KG, TWIN_SHARE * Math.max(u.kg, h.kg)),
    ) ?? null
  );
}

/**
 * The warning on the check before saving a likely duplicate, as [English, Hindi]
 * (owner screens show English only); `day` is "today", "yesterday" or a
 * formatted date; `by` who saved the other one, when known.
 */
export function twinWarning(kg: number, day: string, by?: string): [string, string] {
  const hiDay = day === 'today' ? 'आज' : day === 'yesterday' ? 'कल' : day;
  const enDay = day === 'today' || day === 'yesterday' ? day : `for ${day}`;
  if (by) {
    return [
      `${by} has already saved ${formatKg(kg)} of this crop ${enDay}. Is this a new harvest?`,
      `${by} ने ${hiDay} इस फसल का ${round2(kg)} किलो पहले से सेव किया है। क्या यह नई तुड़ाई है?`,
    ];
  }
  return [
    `${formatKg(kg)} of this crop is already saved ${enDay}. Is this a new harvest?`,
    `इस फसल का ${round2(kg)} किलो ${hiDay} पहले से सेव है। क्या यह नई तुड़ाई है?`,
  ];
}
