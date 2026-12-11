import { describe, expect, it } from 'vitest';
import { categoryOf, parseAmount, parseExpenseDate, planExpenses } from '../../../scripts/import/expenses';
import type { Row } from '../../../scripts/import/appsheet';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('expense sheet: amounts', () => {
  it('reads hand-typed amounts', () => {
    expect(parseAmount(1500)).toBe(1500);
    expect(parseAmount('₹1,26,996.00')).toBe(126996);
    expect(parseAmount('40000/')).toBe(40000);
    expect(parseAmount('1000/-')).toBe(1000);
    expect(parseAmount('100+200+50=350')).toBe(350);
    expect(parseAmount('100+200')).toBe(300);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('see bill')).toBeNull();
    expect(parseAmount(0)).toBeNull();
  });
});

describe('expense sheet: dates', () => {
  it('reads real dates and text, settling day/month by the row above', () => {
    expect(parseExpenseDate(d('2026-12-04'), null)).toEqual(d('2026-12-04'));
    expect(parseExpenseDate('Apr/20/2024', null)).toEqual(d('2024-04-20'));
    expect(parseExpenseDate('2026-02-17', null)).toEqual(d('2026-02-17'));
    expect(parseExpenseDate('18/02/2025 paid to a/c', null)).toEqual(d('2025-02-18'));
    expect(parseExpenseDate('7/23/2026', null)).toEqual(d('2026-07-23'));
    expect(parseExpenseDate('04/019/2026', null)).toEqual(d('2026-04-19'));
    // 04/08: 4 Aug or 8 Apr? The one nearest the row above.
    expect(parseExpenseDate('04/08/2026', d('2026-04-24'))).toEqual(d('2026-04-08'));
    expect(parseExpenseDate('note05/12/2024', d('2024-12-16'))).toEqual(d('2024-12-05'));
    // No year: the row above's.
    expect(parseExpenseDate('14-Sept', d('2024-08-17'))).toEqual(d('2024-09-14'));
    expect(parseExpenseDate('1-May-2026', null)).toEqual(d('2026-05-01'));
    expect(parseExpenseDate('17/02 a/c', d('2025-02-14'))).toEqual(d('2025-02-17'));
    expect(parseExpenseDate('14-Sept', null)).toBeNull();
  });

  it('gives up on what is not a date', () => {
    expect(parseExpenseDate('cash', d('2025-01-01'))).toBeNull();
    expect(parseExpenseDate('', null)).toBeNull();
    expect(parseExpenseDate(null, null)).toBeNull();
    expect(parseExpenseDate('Dec/8/23026', null)).toBeNull();
    expect(parseExpenseDate(new Date(Date.UTC(23026, 11, 8)), null)).toBeNull();
    expect(parseExpenseDate('31/02/2026', null)).toBeNull();
  });
});

describe('expense sheet: categories', () => {
  it('refines the sheet category with what the row says', () => {
    expect(categoryOf('Other', 'helper salary nov')).toBe('salary');
    expect(categoryOf('Civil', 'fencing')).toBe('building');
    expect(categoryOf('Other', 'front wall')).toBe('building');
    expect(categoryOf('Farming', 'Road constructions, pitting labour')).toBe('labour');
    expect(categoryOf('Consultation', 'Land planning visit')).toBe('advice');
    expect(categoryOf('Setup', 'Purchase 24 lac per bigha')).toBe('land');
    expect(categoryOf('Other', 'patwari payment')).toBe('land');
    expect(categoryOf('Farming', 'grass cutter repairing')).toBe('repair');
    expect(categoryOf('Farming', 'labor2 one day')).toBe('labour');
    expect(categoryOf('Farming', 'petrol 3lt')).toBe('fuel');
    expect(categoryOf('Farming', 'veg plants')).toBe('seeds');
    expect(categoryOf('Farming', 'manual rotavator and weeder')).toBe('tools');
    expect(categoryOf('Farming', 'neem oil')).toBe('farming');
    expect(categoryOf('Setup', 'electricity fee')).toBe('setup');
    expect(categoryOf('', 'bulbs')).toBe('other');
  });
});

describe('expense sheet: plan', () => {
  const r = (values: Partial<Record<string, string | number | Date | null>>, row: number) => ({ row, values: values as Row });

  it('keys rows by sheet row, leaves out cancelled, empty and total rows, dates undated rows from above', () => {
    const plan = planExpenses([
      r({ Task: 'No date first', Category: 'Other', Expense: 50 }, 2),
      r({ Task: 'Seeds', Description: 'Seeds', Category: 'Farming', Expense: '₹400.00', Date: d('2026-12-05'), 'Service Status': 'Delivered', 'Payment Status': 'PAID', File: 'Expense_Images/1.File.2.jpg' }, 3),
      r({ Task: 'Cancelled', Category: 'Setup', Expense: 15000, 'Service Status': 'CANCELLED', 'Payment Status': 'CANCELLED' }, 4),
      r({ Task: 'Also cancelled', Expense: 100, 'Payment Status': 'CANCELLED' }, 5),
      r({ Task: 'Drip balance', Category: 'Farming', Expense: '28958', 'Service Status': 'Pending' }, 6),
      r({ Comments: 'a/c', File: '1+2=3' }, 7),
      r({ Expense: 17031158 }, 8),
      r({ Task: 'Pump', Category: 'Setup', Expense: 1000, Date: 'cash', 'Payment Status': 'PAID', Comments: 'see https://drive.google.com/file/d/abc123/view', File: 'invoice-1.pdf' }, 9),
      r({ Task: 'Gate', Category: 'Setup', Expense: 900, Date: d('2026-12-06'), 'Service Status': 'Delivered', 'Payment Status': 'PENDING', File: 'https://drive.google.com/file/d/abc123/view' }, 10),
    ]);
    expect(plan.skipped).toEqual({ cancelled: 2, noAmount: 1, total: 1 });
    expect(plan.guessedDates).toBe(3);
    expect(plan.expenses.map((e) => e.clientId)).toEqual(['sheet:expense:2', 'sheet:expense:3', 'sheet:expense:6', 'sheet:expense:9', 'sheet:expense:10']);
    const [first, seeds, drip, pump, gate] = plan.expenses;
    expect(first).toMatchObject({ spentOn: d('2026-12-05'), notes: 'No date first · No date in sheet', paid: true, category: 'other' });
    expect(seeds).toMatchObject({ amountInr: 400, category: 'seeds', notes: 'Seeds', paid: true, bills: [{ image: 'Expense_Images/1.File.2.jpg' }] });
    expect(drip).toMatchObject({ spentOn: d('2026-12-05'), paid: false, category: 'farming' });
    expect(pump).toMatchObject({ spentOn: d('2026-12-05'), paid: true, bills: [{ driveId: 'abc123' }] });
    expect(pump.notes).toBe('Pump · see https://drive.google.com/file/d/abc123/view · invoice-1.pdf · Date in sheet: cash');
    expect(gate).toMatchObject({ paid: false, bills: [{ driveId: 'abc123' }], notes: 'Gate' });
  });

  it('dates a sheet with no dates at all by today', () => {
    const plan = planExpenses([r({ Task: 'x', Expense: 5 }, 2)]);
    expect(plan.expenses[0].spentOn.getTime() % 86_400_000).toBe(0);
    expect(planExpenses([]).expenses).toEqual([]);
  });
});
