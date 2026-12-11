import { todayISO } from '../draft';
import { periodStart, type Period } from '../harvest';
import type { NavLink } from '../ownerNav';
import type { ExpenseCategory, ExpenseView, MemberFarm } from '../types';
import { canSeeExpenses, canSeeSales } from './access';
import { parseAmount } from './format';
import { MAX_INR } from './forms';
import type { Body } from './ops';

/**
 * Farm expenses on the phone (Sales tab → Expenses, Owners and Managers):
 * the categories as the screens show them, the form ↔ API body, and the
 * totals. Pure functions.
 */

export interface CategoryInfo {
  key: ExpenseCategory;
  en: string;
  hi: string;
  emoji: string;
}

/** Same keys and order as the API's EXPENSE_CATEGORIES. The first eight are the Add expense tiles. */
export const EXPENSE_CATEGORIES: CategoryInfo[] = [
  { key: 'labour', en: 'Labour', hi: 'मज़दूरी', emoji: '👷' },
  { key: 'seeds', en: 'Seeds/plants', hi: 'बीज/पौधे', emoji: '🌱' },
  { key: 'fuel', en: 'Fuel', hi: 'पेट्रोल', emoji: '⛽' },
  { key: 'repair', en: 'Repair', hi: 'मरम्मत', emoji: '🔧' },
  { key: 'tools', en: 'Tools', hi: 'औज़ार', emoji: '🧰' },
  { key: 'salary', en: 'Salary', hi: 'तनख्वाह', emoji: '💰' },
  { key: 'building', en: 'Building', hi: 'निर्माण', emoji: '🧱' },
  { key: 'other', en: 'Other', hi: 'अन्य', emoji: '•••' },
  // From the expense sheet; pickable when fixing an entry.
  { key: 'setup', en: 'Setup', hi: 'सेटअप', emoji: '💧' },
  { key: 'advice', en: 'Advice', hi: 'सलाह', emoji: '🧑‍🌾' },
  { key: 'land', en: 'Land', hi: 'ज़मीन', emoji: '📜' },
  { key: 'farming', en: 'Farming', hi: 'खेती', emoji: '🚜' },
];

/** How many categories Add expense shows as tiles. */
export const TILE_COUNT = 8;

export function categoryInfo(key: string): CategoryInfo {
  return EXPENSE_CATEGORIES.find((c) => c.key === key) ?? EXPENSE_CATEGORIES[TILE_COUNT - 1];
}

/** The tiles for a form: the eight, plus the entry's own category when it is one of the sheet's. */
export function categoryTiles(current?: string | null): CategoryInfo[] {
  const tiles = EXPENSE_CATEGORIES.slice(0, TILE_COUNT);
  const own = EXPENSE_CATEGORIES.find((c) => c.key === current);
  return own && !tiles.includes(own) ? [...tiles, own] : tiles;
}

export interface ExpenseForm {
  date: string;
  amount: string;
  category: ExpenseCategory | null;
  note: string;
  paid: boolean;
}

export function expenseForm(e?: ExpenseView): ExpenseForm {
  return {
    date: e?.spentOn.slice(0, 10) ?? todayISO(),
    amount: e ? String(e.amountInr) : '',
    category: e?.category ?? null,
    note: e?.notes ?? '',
    paid: e?.paid ?? true,
  };
}

export function expenseProblem(f: ExpenseForm): string | null {
  const amount = parseAmount(f.amount, MAX_INR);
  if (amount === null || amount <= 0) return 'Enter the amount in ₹ · रकम डालें';
  if (!f.category) return 'Pick what it was for · किस लिए चुनें';
  return null;
}

export function expenseBody(f: ExpenseForm): Body {
  return {
    spentOn: f.date,
    amountInr: parseAmount(f.amount, MAX_INR),
    category: f.category,
    notes: f.note.trim() || null,
    paid: f.paid,
  };
}

export function expensesInPeriod(rows: ExpenseView[], period: Period, now: Date = new Date()): ExpenseView[] {
  const from = periodStart(period, now);
  return from ? rows.filter((e) => e.spentOn.slice(0, 10) >= from) : rows;
}

export interface ExpenseTotals {
  amountInr: number;
  /** Still to pay. */
  unpaidInr: number;
  count: number;
  /** Biggest first. */
  byCategory: { key: string; label: string; amountInr: number; share: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function expenseTotals(rows: ExpenseView[]): ExpenseTotals {
  const groups = new Map<string, number>();
  let amount = 0;
  let unpaid = 0;
  for (const e of rows) {
    amount += e.amountInr;
    if (!e.paid) unpaid += e.amountInr;
    groups.set(e.category, (groups.get(e.category) ?? 0) + e.amountInr);
  }
  const byCategory = [...groups.entries()]
    .map(([key, sum]) => ({ key, label: categoryInfo(key).en, amountInr: round2(sum), share: amount ? sum / amount : 0 }))
    .sort((a, b) => b.amountInr - a.amountInr || a.label.localeCompare(b.label));
  return { amountInr: round2(amount), unpaidInr: round2(unpaid), count: rows.length, byCategory };
}

/**
 * Sales | Expenses at the top of the Sales tab, for those who may see
 * expenses (Owners and Managers); a Viewer sees no switch.
 */
export function salesSections(farm: MemberFarm | null): NavLink[] {
  if (!canSeeExpenses(farm) || !canSeeSales(farm)) return [];
  return [
    { key: 'sales', label: 'Sales', icon: 'cash-multiple', path: '/sales' },
    { key: 'expenses', label: 'Expenses', icon: 'cash-multiple', path: '/expenses' },
  ];
}
