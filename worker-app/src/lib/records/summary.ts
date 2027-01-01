import { periodStart, type Period } from '../harvest';
import { todayISO } from '../draft';
import type { SaleView, TreeCheckView, TreeView } from '../types';
import { daysSince } from './format';

/** Totals the Sales screen works out on the phone (instant, works offline). */

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function salesInPeriod(sales: SaleView[], period: Period, now: Date = new Date()): SaleView[] {
  const from = periodStart(period, now);
  return from ? sales.filter((s) => s.saleDate.slice(0, 10) >= from) : sales;
}

/** Months with any sale ("2026-12"), newest first: the Sales month filter. */
export function salesMonths(sales: SaleView[]): string[] {
  return [...new Set(sales.map((s) => s.saleDate.slice(0, 7)))].sort().reverse();
}

/** The month "By month" opens on: the latest one before this month ("This month" has its own chip), else the newest. */
export function firstMonth(months: string[], now: Date = new Date()): string | null {
  const current = todayISO(now).slice(0, 7);
  return months.find((m) => m < current) ?? months[0] ?? null;
}

export function salesInMonth(sales: SaleView[], month: string | null): SaleView[] {
  return sales.filter((s) => s.saleDate.slice(0, 7) === month);
}

export interface SalesTotals {
  amountInr: number;
  quantityKg: number;
  count: number;
  /** Biggest earners first. `perKg`: rupees ÷ kilograms of the sales that have kilograms; null when none do. */
  byCrop: { key: string; label: string; amountInr: number; share: number; perKg: number | null }[];
}

export function salesTotals(sales: SaleView[]): SalesTotals {
  const groups = new Map<string, { key: string; label: string; amountInr: number; pricedInr: number; kg: number }>();
  let amount = 0;
  let kg = 0;
  for (const s of sales) {
    amount += s.amountInr;
    kg += s.quantityKg ?? 0;
    const key = s.crop?.id ?? 'other';
    const g = groups.get(key) ?? { key, label: s.crop?.name ?? 'Other goods', amountInr: 0, pricedInr: 0, kg: 0 };
    g.amountInr += s.amountInr;
    if (s.quantityKg) {
      g.pricedInr += s.amountInr;
      g.kg += s.quantityKg;
    }
    groups.set(key, g);
  }
  const byCrop = [...groups.values()]
    .sort((a, b) => b.amountInr - a.amountInr || a.label.localeCompare(b.label))
    .map(({ pricedInr, kg: cropKg, ...g }) => ({
      ...g,
      amountInr: round2(g.amountInr),
      share: amount ? g.amountInr / amount : 0,
      perKg: cropKg > 0 ? round2(pricedInr / cropKg) : null,
    }));
  return { amountInr: round2(amount), quantityKg: round2(kg), count: sales.length, byCrop };
}

/** Who a sale went to, as the lists show it: the buyer, "Market" or "Walk-in". */
export function buyerLabel(s: Pick<SaleView, 'customer' | 'market'>): string {
  return s.customer?.name ?? (s.market ? 'Market' : 'Walk-in');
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

/** The Trees dashboard numbers: how many of each health, and how many are due a look. */
export interface TreeStats {
  total: number;
  healthy: number;
  unhealthy: number;
  dead: number;
  /** No health recorded yet. */
  unknown: number;
  due: number;
}

export function treeStats(trees: TreeView[], now: Date = new Date()): TreeStats {
  const s: TreeStats = { total: trees.length, healthy: 0, unhealthy: 0, dead: 0, unknown: 0, due: 0 };
  for (const t of trees) {
    if (t.health === 'HEALTHY') s.healthy += 1;
    else if (t.health === 'UNHEALTHY') s.unhealthy += 1;
    else if (t.health === 'DEAD') s.dead += 1;
    else s.unknown += 1;
    if (checkDue(t, now)) s.due += 1;
  }
  return s;
}

export type TreeGrouping = 'crop' | 'field';

export interface TreeGroup {
  key: string;
  label: string;
  /** Hindi name of the crop (crop groups only). */
  hi: string | null;
  trees: TreeView[];
  due: number;
  unhealthy: number;
}

/** Trees by crop or by field, biggest group first; trees in tag order inside. */
export function groupTrees(trees: TreeView[], by: TreeGrouping, now: Date = new Date()): TreeGroup[] {
  const groups = new Map<string, TreeGroup>();
  for (const t of trees) {
    const key = by === 'crop' ? t.crop.id : (t.zone?.id ?? 'none');
    const g = groups.get(key) ?? {
      key,
      label: by === 'crop' ? t.crop.name : (t.zone?.name ?? 'No field set'),
      hi: by === 'crop' ? t.crop.localName : null,
      trees: [],
      due: 0,
      unhealthy: 0,
    };
    g.trees.push(t);
    if (checkDue(t, now)) g.due += 1;
    if (t.health === 'UNHEALTHY') g.unhealthy += 1;
    groups.set(key, g);
  }
  for (const g of groups.values()) g.trees.sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  return [...groups.values()].sort((a, b) => b.trees.length - a.trees.length || a.label.localeCompare(b.label));
}

/** One photo from a tree check, dated by when it was taken (growth is judged by photo date). */
export interface GrowthPhoto {
  url: string;
  treeId: string;
  tag: string;
  /** Local day the photo was taken; the check's day when the photo has no date. */
  day: string;
}

/** The newest tree-check photos, newest first, for the Trees dashboard. */
export function growthPhotos(checks: TreeCheckView[], trees: TreeView[], limit = 10): GrowthPhoto[] {
  const tags = new Map(trees.map((t) => [t.id, t.tag]));
  const out: GrowthPhoto[] = [];
  for (const k of checks) {
    const tag = tags.get(k.treeId);
    if (!tag) continue;
    for (const p of k.photos) out.push({ url: p.url, treeId: k.treeId, tag, day: p.takenAt ? todayISO(new Date(p.takenAt)) : k.checkDate.slice(0, 10) });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day)).slice(0, limit);
}
