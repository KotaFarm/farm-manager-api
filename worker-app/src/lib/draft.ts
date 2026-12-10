import { farmDayOf } from './farmTime';
import type { CreateActivityPayload, LineInput } from './types';

/** Rules for the Add Work form. Pure functions — no UI, no network. */

export const MIN_WORKERS = 1;
export const MAX_WORKERS = 50;
export const HOURS_STEP = 0.5;
export const MIN_HOURS = 0.5;
export const MAX_HOURS = 12;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** People × hours each. */
export function labourHours(line: { workerCount: number; hoursEach: number }): number {
  return round2(line.workerCount * line.hoursEach);
}

export function totalLabourHours(lines: { workerCount: number; hoursEach: number }[]): number {
  return round2(lines.reduce((sum, l) => sum + labourHours(l), 0));
}

export function stepWorkers(current: number, delta: 1 | -1): number {
  return Math.min(MAX_WORKERS, Math.max(MIN_WORKERS, current + delta));
}

export function stepHours(current: number, delta: 1 | -1): number {
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, current + delta * HOURS_STEP));
}

/** The line being filled in, if it's complete enough to keep (zone is optional). */
export function lineFrom(selection: {
  activityTypeId: string | null;
  zoneId: string | null;
  workerCount: number;
  hoursEach: number;
}): LineInput | null {
  if (!selection.activityTypeId) return null;
  return {
    activityTypeId: selection.activityTypeId,
    ...(selection.zoneId ? { zoneId: selection.zoneId } : {}),
    workerCount: selection.workerCount,
    hoursEach: selection.hoursEach,
  };
}

/**
 * Show the picture check before every save (true), or only when an entry
 * looks unusual (false: fewer taps; Undo on the home screen covers the rest).
 */
export const CHECK_EVERY_SAVE = false;

/** Hours each at or above this look like a typing slip. */
export const LONG_HOURS = 10;
/** People at or above this on one line look like a slip. */
export const MANY_WORKERS = 10;

/** Work that is worth a second look before saving (very long days, many people). */
export function workLooksOdd(lines: { workerCount: number; hoursEach: number }[]): boolean {
  return lines.some((l) => l.hoursEach >= LONG_HOURS || l.workerCount >= MANY_WORKERS);
}

/**
 * Today on the farm (the farm's time zone, `farmTime.ts`), as YYYY-MM-DD,
 * wherever the phone is: an entry made from California lands on the
 * farm's day. With a moment, the farm's day at that moment.
 */
export function todayISO(now: Date = new Date()): string {
  return farmDayOf(now);
}

/** The API request for a finished entry. */
export function buildPayload(args: {
  clientId: string;
  date: string;
  lines: LineInput[];
  note: string;
  location: { latitude: number; longitude: number } | null;
}): CreateActivityPayload {
  const note = args.note.trim();
  return {
    activityDate: args.date,
    clientId: args.clientId,
    lines: args.lines,
    ...(note ? { description: note } : {}),
    ...(args.location ?? {}),
  };
}

/** The last work a worker saved on this phone, for "Same as yesterday". */
export interface LastWork {
  date: string;
  lines: LineInput[];
}

/** The lines of last time's work that still fit the farm (a deleted field is dropped; deleted work drops the line). */
export function usableLines(lines: LineInput[], catalog: { activityTypes: { id: string }[]; zones: { id: string }[] }): LineInput[] {
  const types = new Set(catalog.activityTypes.map((t) => t.id));
  const zones = new Set(catalog.zones.map((z) => z.id));
  return lines
    .filter((l) => types.has(l.activityTypeId))
    .map(({ zoneId, ...rest }) => (zoneId && zones.has(zoneId) ? { ...rest, zoneId } : rest));
}

/** "Same as yesterday" (English and Hindi), or the day it was. */
export function sameAsLabel(date: string, today: string, yesterday: string, dayLabel: (iso: string) => string): { en: string; hi: string } {
  if (date === today) return { en: 'Same as earlier today', hi: 'आज पहले जैसा' };
  if (date === yesterday) return { en: 'Same as yesterday', hi: 'कल जैसा' };
  return { en: `Same as ${dayLabel(date)}`, hi: 'पिछली बार जैसा' };
}

/** A short summary of the work, e.g. "Weeding · Okra Field, Irrigation". */
export function workLabel(lines: LineInput[], typeName: (id: string) => string, zoneName: (id?: string) => string | undefined): string {
  return lines.map((l) => [typeName(l.activityTypeId), zoneName(l.zoneId)].filter(Boolean).join(' · ')).join(', ');
}
