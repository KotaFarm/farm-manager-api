import { todayISO } from '../draft';
import type { CustomerView, PlantingMethod, PlantingStatus, PlantingView, SaleView, TreeHealth, TreeView } from '../types';
import { parseAmount, parseCount } from './format';
import type { Body } from './ops';

/**
 * Form state ↔ API bodies for the record editors. Pure functions. Editors
 * send only the fields that changed, so two people editing different
 * fields of one record don't undo each other.
 */

export const MAX_INR = 100_000_000;
export const MAX_KG = 100_000;
export const MAX_COUNT = 1_000_000;

/** Fields whose value differs between two bodies. */
export function diff(before: Body, after: Body): Body {
  const out: Body = {};
  for (const [k, v] of Object.entries(after)) if (JSON.stringify(v) !== JSON.stringify(before[k])) out[k] = v;
  return out;
}

/** Drop empty fields (for creates); a `false` switch is the default, so it is left out too. */
export function compact(body: Body): Body {
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false));
}

const text = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const note = (s: string) => s.trim() || null;

// ── Sales ──

export interface SaleForm {
  date: string;
  amount: string;
  cropId: string | null;
  kg: string;
  customerId: string | null;
  /** Sold at a market: no buyer. */
  market: boolean;
  note: string;
}

export function saleForm(s?: SaleView): SaleForm {
  return {
    date: s?.saleDate.slice(0, 10) ?? todayISO(),
    amount: text(s?.amountInr),
    cropId: s?.crop?.id ?? null,
    kg: text(s?.quantityKg),
    customerId: s?.customer?.id ?? null,
    market: !!s?.market,
    note: s?.notes ?? '',
  };
}

export function saleProblem(f: SaleForm): string | null {
  if (parseAmount(f.amount, MAX_INR) === null) return 'Enter the amount in ₹ · रकम डालें';
  if (f.kg.trim() && parseAmount(f.kg, MAX_KG) === null) return 'Kilograms must be a number · किलो सही डालें';
  return null;
}

export function saleBody(f: SaleForm): Body {
  return {
    saleDate: f.date,
    amountInr: parseAmount(f.amount, MAX_INR),
    cropId: f.cropId,
    quantityKg: f.kg.trim() ? parseAmount(f.kg, MAX_KG) : null,
    customerId: f.market ? null : f.customerId,
    market: f.market,
    notes: note(f.note),
  };
}

// ── Customers ──

export interface CustomerForm {
  name: string;
  phone: string;
  location: string;
}

export function customerForm(c?: CustomerView): CustomerForm {
  return { name: c?.name ?? '', phone: c?.phone ?? '', location: c?.location ?? '' };
}

export function customerProblem(f: CustomerForm): string | null {
  if (!f.name.trim()) return 'Enter a name · नाम डालें';
  if (f.phone.trim() && !/^\+?[0-9 -]{6,20}$/.test(f.phone.trim())) return 'Phone must be digits · फ़ोन नंबर सही डालें';
  return null;
}

export function customerBody(f: CustomerForm): Body {
  return { name: f.name.trim(), phone: note(f.phone), location: note(f.location) };
}

// ── Plantings ──

export interface PlantingForm {
  date: string;
  cropId: string | null;
  zoneId: string | null;
  method: PlantingMethod | null;
  status: PlantingStatus | null;
  /** Seed in grams (the API keeps kilograms). */
  seedGrams: string;
  saplings: string;
  note: string;
}

export function plantingForm(p?: PlantingView): PlantingForm {
  return {
    date: p?.sowDate.slice(0, 10) ?? todayISO(),
    cropId: p?.crop.id ?? null,
    zoneId: p?.zone?.id ?? null,
    method: p?.method ?? null,
    status: p?.status ?? null,
    seedGrams: p?.seedKg ? String(Math.round(p.seedKg * 1000 * 10) / 10) : '',
    saplings: text(p?.saplings),
    note: p?.notes ?? '',
  };
}

export function plantingProblem(f: PlantingForm): string | null {
  if (!f.cropId) return 'Pick the crop · फसल चुनें';
  if (f.seedGrams.trim() && parseAmount(f.seedGrams, MAX_KG * 1000) === null) return 'Seed must be a number of grams · बीज ग्राम में डालें';
  if (f.saplings.trim() && parseCount(f.saplings, MAX_COUNT) === null) return 'Plants must be a whole number · पौधे गिनती में डालें';
  return null;
}

export function plantingBody(f: PlantingForm): Body {
  const grams = parseAmount(f.seedGrams, MAX_KG * 1000);
  return {
    sowDate: f.date,
    cropId: f.cropId,
    zoneId: f.zoneId,
    method: f.method,
    status: f.status,
    seedKg: grams === null ? null : Math.max(1, Math.round(grams)) / 1000,
    saplings: parseCount(f.saplings, MAX_COUNT),
    notes: note(f.note),
  };
}

// ── Trees ──

export interface TreeForm {
  tag: string;
  cropId: string | null;
  zoneId: string | null;
  taggedDate: string;
  health: TreeHealth | null;
  note: string;
}

export function treeForm(t?: TreeView): TreeForm {
  return {
    tag: t?.tag ?? '',
    cropId: t?.crop.id ?? null,
    zoneId: t?.zone?.id ?? null,
    taggedDate: t ? (t.taggedDate?.slice(0, 10) ?? '') : todayISO(),
    health: t ? t.health : 'HEALTHY',
    note: t?.notes ?? '',
  };
}

/** The tag must be there and not used by another tree. */
export function treeProblem(f: TreeForm, trees: TreeView[], selfId?: string): string | null {
  const tag = f.tag.trim();
  if (!tag) return 'Enter the tag, e.g. S-048 · टैग डालें';
  if (trees.some((t) => t.id !== selfId && t.tag.toLowerCase() === tag.toLowerCase())) return `Tag ${tag} is already used · यह टैग पहले से है`;
  if (!f.cropId) return 'Pick the species · पेड़ की किस्म चुनें';
  return null;
}

export function treeBody(f: TreeForm): Body {
  return {
    tag: f.tag.trim(),
    cropId: f.cropId,
    zoneId: f.zoneId,
    taggedDate: f.taggedDate || null,
    health: f.health,
    notes: note(f.note),
  };
}

/** Suggest the next tag after the highest one with the same prefix (S-047 → S-048). */
export function nextTag(trees: TreeView[]): string {
  let best: { prefix: string; n: number; width: number } | null = null;
  for (const t of trees) {
    const m = /^(.*?)(\d+)$/.exec(t.tag);
    if (m && (!best || Number(m[2]) > best.n)) best = { prefix: m[1], n: Number(m[2]), width: m[2].length };
  }
  return best ? `${best.prefix}${String(best.n + 1).padStart(best.width, '0')}` : '';
}
