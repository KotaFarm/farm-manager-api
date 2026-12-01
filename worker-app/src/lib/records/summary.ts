import { periodStart, type Period } from '../harvest';
import type { SaleView, TreeView } from '../types';
import { daysSince, shiftDate } from './format';

/** Totals the Sales screen works out on the phone (instant, works offline). */

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function salesInPeriod(sales: SaleView[], period: Period, now: Date = new Date()): SaleView[] {
  const from = periodStart(period, now);
  return from ? sales.filter((s) => s.saleDate.slice(0, 10) >= from) : sales;
}

export interface SalesTotals {
  amountInr: number;
  quantityKg: number;
  count: number;
  /** Biggest earners first. */
  byCrop: { key: string; label: string; amountInr: number; share: number }[];
}

export function salesTotals(sales: SaleView[]): SalesTotals {
  const groups = new Map<string, { key: string; label: string; amountInr: number }>();
  let amount = 0;
  let kg = 0;
  for (const s of sales) {
    amount += s.amountInr;
    kg += s.quantityKg ?? 0;
    const key = s.crop?.id ?? 'other';
    const g = groups.get(key) ?? { key, label: s.crop?.name ?? 'Other goods', amountInr: 0 };
    g.amountInr += s.amountInr;
    groups.set(key, g);
  }
  const byCrop = [...groups.values()]
    .sort((a, b) => b.amountInr - a.amountInr || a.label.localeCompare(b.label))
    .map((g) => ({ ...g, amountInr: round2(g.amountInr), share: amount ? g.amountInr / amount : 0 }));
  return { amountInr: round2(amount), quantityKg: round2(kg), count: sales.length, byCrop };
}

/** Per customer: number of sales and rupees. */
export function customerStats(sales: SaleView[]): Map<string, { count: number; amountInr: number }> {
  const out = new Map<string, { count: number; amountInr: number }>();
  for (const s of sales) {
    if (!s.customer) continue;
    const st = out.get(s.customer.id) ?? { count: 0, amountInr: 0 };
    st.count += 1;
    st.amountInr = round2(st.amountInr + s.amountInr);
    out.set(s.customer.id, st);
  }
  return out;
}

/** Customer ids, most sales first (for the buyer chips). */
export function regulars(sales: SaleView[]): string[] {
  return mostUsed(sales, (s) => s.customer?.id);
}

/** Consecutive runs of the same date, for day headers. */
export function byDay<T>(rows: T[], date: (r: T) => string): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const r of rows) {
    const day = date(r).slice(0, 10);
    const last = out[out.length - 1];
    if (last?.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

/** Ids by how often they appear, most first (e.g. crops most sold). */
export function mostUsed<T>(rows: T[], id: (r: T) => string | null | undefined): string[] {
  const n = new Map<string, number>();
  for (const r of rows) {
    const k = id(r);
    if (k) n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

/** Trees not looked at for this many days show under "Check due". */
export const CHECK_DUE_DAYS = 30;

/** Is this (living) tree due for a look? */
export function checkDue(t: TreeView, now: Date = new Date()): boolean {
  return t.health !== 'DEAD' && (!t.lastCheckDate || daysSince(t.lastCheckDate, now) >= CHECK_DUE_DAYS);
}

/** Money taken on each of the last `days` days, oldest first (today last), for the Today trend. */
export function salesByDay(sales: SaleView[], today: string, days = 7): { day: string; amountInr: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: shiftDate(today, i - days + 1), amountInr: 0 }));
  const index = new Map(out.map((d, i) => [d.day, i]));
  for (const s of sales) {
    const i = index.get(s.saleDate.slice(0, 10));
    if (i !== undefined) out[i].amountInr += s.amountInr;
  }
  return out;
}
