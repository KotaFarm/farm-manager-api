import { todayISO } from '../draft';

/** Formatting for the owner record screens. Pure functions. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** ₹1,20,500 (Indian grouping), paise only when there are any. */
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

/** "3 Dec" this year, "3 Dec 2025" otherwise. Takes ISO dates or timestamps. */
export function formatDate(iso: string, now: Date = new Date()): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const label = `${d} ${MONTHS[m - 1]}`;
  return y === now.getFullYear() ? label : `${label} ${y}`;
}

/** "1 Dec, 9:14 AM" for a moment, in the phone's time zone. */
export function formatDateTime(iso: string, now: Date = new Date()): string {
  const t = new Date(iso);
  const day = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const h = t.getHours();
  return `${formatDate(day, now)}, ${h % 12 || 12}:${String(t.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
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
  return formatDate(iso, now);
}

/** "Added by Gagan · 3 Dec · Edited by Asha · 4 Dec" (the audit trail). */
export function auditLine(
  row: { enteredByLabel: string | null; editedByLabel: string | null; createdAt: string; updatedAt?: string },
  now: Date = new Date(),
): string {
  const added = `Added by ${row.enteredByLabel ?? 'unknown'} · ${formatDate(row.createdAt, now)}`;
  if (!row.editedByLabel) return added;
  return `${added} · Edited by ${row.editedByLabel} · ${formatDate(row.updatedAt ?? row.createdAt, now)}`;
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
