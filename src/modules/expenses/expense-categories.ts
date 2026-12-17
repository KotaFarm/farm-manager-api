/**
 * What money was spent on. Keys are stored in `expenses.category`; never
 * rename one (phones and the sheet sync keep them). The app shows the
 * first eight as tiles on Add expense (`EXPENSE_TILES`); the rest come from
 * the farm's expense sheet and can be picked when fixing an entry.
 */
export const EXPENSE_CATEGORIES = [
  'labour',
  'seeds',
  'fuel',
  'repair',
  'tools',
  'salary',
  'building',
  'other',
  'setup',
  'advice',
  'land',
  'farming',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** English names, as the app shows them (`worker-app/src/lib/records/expenses.ts`); used in notifications. */
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  labour: 'Labour',
  seeds: 'Seeds/plants',
  fuel: 'Fuel',
  repair: 'Repair',
  tools: 'Tools',
  salary: 'Salary',
  building: 'Building',
  other: 'Other',
  setup: 'Setup',
  advice: 'Advice',
  land: 'Land',
  farming: 'Farming',
};
