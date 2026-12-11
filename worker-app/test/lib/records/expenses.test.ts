import { todayISO } from '../../../src/lib/draft';
import {
  EXPENSE_CATEGORIES, TILE_COUNT, categoryInfo, categoryTiles, expenseBody, expenseForm, expenseProblem, expenseTotals, expensesInPeriod, salesSections,
} from '../../../src/lib/records/expenses';
import type { MemberFarm } from '../../../src/lib/types';
import { expense } from './fixtures';

const farm = (role: string): MemberFarm => ({ id: 'f', name: 'F', slug: 'f', role });

test('categories: the eight tiles, the sheet ones only when an entry has one, unknown keys show as Other', () => {
  expect(EXPENSE_CATEGORIES.slice(0, TILE_COUNT).map((c) => c.key)).toEqual(['labour', 'seeds', 'fuel', 'repair', 'tools', 'salary', 'building', 'other']);
  expect(categoryTiles(null)).toHaveLength(8);
  expect(categoryTiles('fuel')).toHaveLength(8);
  expect(categoryTiles('land').at(-1)?.key).toBe('land');
  expect(categoryInfo('advice').en).toBe('Advice');
  expect(categoryInfo('nonsense').key).toBe('other');
});

test('form: new one is today, paid; an entry fills it; problems; body', () => {
  const blank = expenseForm();
  expect(blank).toEqual({ date: todayISO(), amount: '', category: null, note: '', paid: true });
  expect(expenseProblem(blank)).toMatch(/amount/);
  expect(expenseProblem({ ...blank, amount: '0' })).toMatch(/amount/);
  expect(expenseProblem({ ...blank, amount: '12' })).toMatch(/what it was for/);
  expect(expenseProblem({ ...blank, amount: '12', category: 'fuel' })).toBeNull();
  const f = expenseForm(expense({ spentOn: '2026-11-30T00:00:00.000Z', notes: null, paid: false }));
  expect(f).toEqual({ date: '2026-11-30', amount: '1500', category: 'fuel', note: '', paid: false });
  expect(expenseBody({ ...f, note: '  Pump  ' })).toEqual({ spentOn: '2026-11-30', amountInr: 1500, category: 'fuel', notes: 'Pump', paid: false });
  expect(expenseBody(f).notes).toBeNull();
});

test('period and totals: still to pay, by category biggest first (ties A–Z); nothing spent', () => {
  const now = new Date('2026-12-10T10:00:00+05:30');
  const rows = [
    expense({ id: '1', spentOn: '2026-12-02', amountInr: 100, category: 'tools' }),
    expense({ id: '2', spentOn: '2026-12-03', amountInr: 100, category: 'fuel', paid: false }),
    expense({ id: '3', spentOn: '2025-01-01', amountInr: 50.555, category: 'fuel' }),
  ];
  expect(expensesInPeriod(rows, 'month', now).map((e) => e.id)).toEqual(['1', '2']);
  expect(expensesInPeriod(rows, 'all', now)).toHaveLength(3);
  const t = expenseTotals(expensesInPeriod(rows, 'month', now));
  expect(t).toMatchObject({ amountInr: 200, unpaidInr: 100, count: 2 });
  expect(t.byCategory.map((g) => [g.label, g.share])).toEqual([['Fuel', 0.5], ['Tools', 0.5]]);
  expect(expenseTotals([])).toEqual({ amountInr: 0, unpaidInr: 0, count: 0, byCategory: [] });
  expect(expenseTotals([expense({ amountInr: 0 })]).byCategory[0].share).toBe(0);
});

test('Sales | Expenses switch only for Owners and Managers', () => {
  expect(salesSections(farm('admin')).map((s) => s.path)).toEqual(['/sales', '/expenses']);
  expect(salesSections(farm('supervisor'))).toHaveLength(2);
  expect(salesSections(farm('viewer'))).toEqual([]);
  expect(salesSections(farm('office'))).toEqual([]);
  expect(salesSections(null)).toEqual([]);
});
