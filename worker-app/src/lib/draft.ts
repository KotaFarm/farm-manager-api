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

/** Today's date on the phone's clock, as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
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
