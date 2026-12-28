import { todayISO } from '../draft';
import { awayFromFarm, farmClock, farmZoneName } from '../farmTime';

/** Formatting for the owner record screens. Pure functions. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** ₹1,20,500 (Indian grouping), paise only when there are any. */
/** "₹116/kg": a price per kilogram, whole rupees. */
export function perKgLabel(perKg: number): string {
  return `₹${Math.round(perKg)}/kg`;
}

export function formatInr(n: number): string {
  const sign = n < 0 ? '-' : '';
  const [whole, paise] = round2(Math.abs(n)).toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${sign}₹${grouped}${paise === '00' ? '' : `.${paise}`}`;
}

/** "2.5 kg". */
export function formatKg(kg: number): string {
  return `${round2(kg)} kg`;
}

/**
 * "3 Dec" this year (the farm's year), "3 Dec 2025" otherwise. Takes a
 * calendar day (an entry's date, "2026-12-03" or "2026-12-03T00:00:00.000Z"):
 * it is shown as it is. A moment someone did something (`createdAt`) goes
 * through `formatMomentDay` instead.
 */
export function formatDate(iso: string, now: Date = new Date()): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const label = `${d} ${MONTHS[m - 1]}`;
  return String(y) === todayISO(now).slice(0, 4) ? label : `${label} ${y}`;
}

/** "Oct 2026" for "2026-10". */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** The farm's day of a moment ("2026-12-09T20:00:00Z" → "10 Dec" in India). */
export function formatMomentDay(iso: string, now: Date = new Date()): string {
  return formatDate(todayISO(new Date(iso)), now);
}

/**
 * "1 Dec, 9:14 AM" for a moment, on the farm's clock (India), wherever the
 * phone is: a time Gagan reads in California is the farm's time. When the
 * phone isn't on the farm's zone the zone is named ("1 Dec, 9:14 AM IST"),
 * so it isn't taken for local time.
 */
export function formatDateTime(iso: string, now: Date = new Date()): string {
  const t = new Date(iso);
  const { year, month, day, hour, minute } = farmClock(t);
  const date = String(year) === todayISO(now).slice(0, 4) ? `${day} ${MONTHS[month - 1]}` : `${day} ${MONTHS[month - 1]} ${year}`;
  const zone = awayFromFarm(t) ? farmZoneName(t) : null;
  return `${date}, ${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}${zone ? ` ${zone}` : ''}`;
}

/** Whole days from an ISO date to today (0 = today). */
export function daysSince(iso: string, now: Date = new Date()): number {
  const day = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((day(todayISO(now)) - day(iso.slice(0, 10))) / 86_400_000);
}

/** "today", "yesterday", "12 days ago". */
export function agoLabel(iso: string, now: Date = new Date()): string {
  const n = daysSince(iso, now);
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  return `${n} days ago`;
}

/** The ISO date `days` away from `iso`. */
export function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "just now", "5 min ago", "3 h ago", "2 Dec" — for "last updated". */
export function sinceLabel(iso: string, now: Date = new Date()): string {
  const mins = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  return formatMomentDay(iso, now);
}

/** "Added by Gagan · 3 Dec · Edited by Asha · 4 Dec" (the audit trail). */
export function auditLine(
  row: { enteredByLabel: string | null; editedByLabel: string | null; createdAt: string; updatedAt?: string },
  now: Date = new Date(),
): string {
  const added = `Added by ${row.enteredByLabel ?? 'unknown'} · ${formatMomentDay(row.createdAt, now)}`;
  if (!row.editedByLabel) return added;
  return `${added} · Edited by ${row.editedByLabel} · ${formatMomentDay(row.updatedAt ?? row.createdAt, now)}`;
}

/** What someone typed → a positive number (accepts "2,5"), or null. */
export function parseAmount(text: string, max: number): number | null {
  const raw = text.trim();
  // "2,5" is 2.5; "1,20,000" is 120000.
  const t = /^\d+,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : raw.replace(/,/g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const n = round2(Number(t));
  return n > 0 && n <= max ? n : null;
}

/** "35" → 35 (whole numbers only), else null. */
export function parseCount(text: string, max: number): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= max ? n : null;
}
