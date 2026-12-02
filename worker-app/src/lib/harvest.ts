import { bi } from './lang';
import { todayISO } from './draft';
import type { CreateHarvestPayload, Grade } from './types';

/** Rules for the Add Harvest form. Pure functions — no UI, no network. */

export const MAX_KG = 10000;

/** Quick-add buttons under the weight (kg). */
export const KG_STEPS = [0.1, 0.5, 1, 5] as const;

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

/** Add a quick step to the weight, kept between 0 and MAX_KG. */
export function addKg(current: number, step: number): number {
  return Math.min(MAX_KG, Math.max(0, round2(current + step)));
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

/** "2.5 kg" — no trailing zeros. */
export function formatKg(kg: number): string {
  return `${round2(kg)} kg`;
}

/** Yesterday on the phone's clock, as YYYY-MM-DD. */
export function yesterdayISO(now: Date = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return todayISO(d);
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
