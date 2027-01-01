import { awayFromFarm, farmZoneName, setFarmZone } from '../../../src/lib/farmTime';
import { agoLabel, auditLine, daysSince, formatDate, formatDateTime, formatInr, perKgLabel, formatMomentDay, formatKg, parseAmount, parseCount, shiftDate, sinceLabel } from '../../../src/lib/records/format';
import {
  compact, customerBody, customerForm, customerProblem, diff, nextTag, plantingBody, plantingForm, plantingProblem,
  saleBody, saleForm, saleProblem, treeBody, treeForm, treeProblem,
} from '../../../src/lib/records/forms';
import { HEALTH, METHODS, label } from '../../../src/lib/records/labels';
import { canSeePlantings, canSeeSales, canSeeTrees, modeBadge, recordsAccess } from '../../../src/lib/records/access';
import type { MemberFarm } from '../../../src/lib/types';
import { byDay, customerStats, firstMonth, mostUsed, regulars, salesInMonth, salesInPeriod, salesMonths, salesTotals } from '../../../src/lib/records/summary';
import { customer, planting, sale, tree } from './fixtures';

const now = new Date('2026-12-01T09:00:00');

describe('format', () => {
  test('rupees with Indian grouping', () => {
    expect(perKgLabel(115.8)).toBe('₹116/kg');
    expect(formatInr(0)).toBe('₹0');
    expect(formatInr(540)).toBe('₹540');
    expect(formatInr(120500)).toBe('₹1,20,500');
    expect(formatInr(12345678.5)).toBe('₹1,23,45,678.50');
    expect(formatInr(-1500)).toBe('-₹1,500');
    expect(formatKg(2.499)).toBe('2.5 kg');
  });

  test('dates: short this year, with year otherwise; days ago', () => {
    expect(formatDate('2026-12-01T00:00:00.000Z', now)).toBe('1 Dec');
    expect(formatDate('2025-03-09', now)).toBe('9 Mar 2025');
    expect(daysSince('2026-11-27', now)).toBe(4);
    expect(agoLabel('2026-12-01', now)).toBe('today');
    expect(agoLabel('2026-12-05', now)).toBe('today');
    expect(agoLabel('2026-11-30', now)).toBe('yesterday');
    expect(agoLabel('2026-11-20', now)).toBe('11 days ago');
    expect(shiftDate('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftDate('2026-12-31T00:00:00Z', 1)).toBe('2027-01-01');
  });

  test('"updated" labels', () => {
    const t = now.getTime();
    expect(sinceLabel(new Date(t - 20_000).toISOString(), now)).toBe('just now');
    expect(sinceLabel(new Date(t - 5 * 60_000).toISOString(), now)).toBe('5 min ago');
    expect(sinceLabel(new Date(t - 3 * 3600_000).toISOString(), now)).toBe('3 h ago');
    expect(sinceLabel('2026-11-20T00:00:00.000Z', now)).toBe('20 Nov');
  });

  test('audit line: who added, and who last edited', () => {
    expect(auditLine({ enteredByLabel: 'Gagan', editedByLabel: null, createdAt: '2026-11-30T10:00:00Z' }, now)).toBe('Added by Gagan · 30 Nov');
    expect(auditLine({ enteredByLabel: null, editedByLabel: 'Asha', createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' }, now))
      .toBe('Added by unknown · 30 Nov · Edited by Asha · 1 Dec');
    expect(auditLine({ enteredByLabel: 'G', editedByLabel: 'A', createdAt: '2026-11-30T10:00:00Z' }, now)).toBe('Added by G · 30 Nov · Edited by A · 30 Nov');
  });

  test('defaults to the phone clock', () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(typeof formatDate(today)).toBe('string');
    expect(daysSince('2000-01-01')).toBeGreaterThan(1000);
    expect(agoLabel('2000-01-01')).toMatch(/days ago/);
    expect(sinceLabel(new Date().toISOString())).toBe('just now');
    expect(auditLine({ enteredByLabel: 'G', editedByLabel: null, createdAt: '2000-01-01T00:00:00Z' })).toBe('Added by G · 1 Jan 2000');
    expect(salesInPeriod([sale({ saleDate: '2000-01-01' })], 'year')).toEqual([]);
  });

  test('numbers people type', () => {
    expect(parseAmount('1250', 1e6)).toBe(1250);
    expect(parseAmount(' 2,5 ', 1e6)).toBe(2.5);
    expect(parseAmount('1,20,000', 1e6)).toBe(120000);
    expect(parseAmount('0.333', 1e6)).toBe(0.33);
    expect(parseAmount('abc', 1e6)).toBeNull();
    expect(parseAmount('0', 1e6)).toBeNull();
    expect(parseAmount('2000', 1000)).toBeNull();
    expect(parseCount('35', 100)).toBe(35);
    expect(parseCount('3.5', 100)).toBeNull();
    expect(parseCount('0', 100)).toBeNull();
    expect(parseCount('500', 100)).toBeNull();
  });
});

describe('forms', () => {
  test('diff keeps only changed fields; compact drops empty ones', () => {
    expect(diff({ a: 1, b: null, c: 'x' }, { a: 1, b: 2, c: 'y' })).toEqual({ b: 2, c: 'y' });
    expect(compact({ a: 1, b: null, c: '', d: undefined, e: 0, f: false, g: true })).toEqual({ a: 1, e: 0, g: true });
  });

  test('sale form round trip, problems and body', () => {
    const f = saleForm(sale({ notes: 'cash' }));
    expect(f).toEqual({ date: '2026-11-30', amount: '240', cropId: '1', kg: '4', customerId: '7', market: false, note: 'cash' });
    expect(saleForm(sale({ customer: null, market: true })).market).toBe(true);
    // A market sale never carries a buyer.
    expect(saleBody({ ...f, market: true })).toMatchObject({ customerId: null, market: true });
    expect(saleForm()).toMatchObject({ amount: '', cropId: null, kg: '', customerId: null, note: '' });
    expect(saleForm(sale({ crop: null, customer: null, quantityKg: null, notes: null }))).toMatchObject({ cropId: null, kg: '', customerId: null, note: '' });
    expect(saleProblem({ ...f, amount: '' })).toMatch(/amount/);
    expect(saleProblem({ ...f, kg: 'x' })).toMatch(/Kilograms/);
    expect(saleProblem(f)).toBeNull();
    expect(saleBody({ ...f, kg: '2,5' }).quantityKg).toBe(2.5);
    expect(saleBody({ ...f, kg: ' ', note: '  ' })).toEqual({ saleDate: '2026-11-30', amountInr: 240, cropId: '1', quantityKg: null, customerId: '7', market: false, notes: null });
  });

  test('customer form', () => {
    const f = customerForm(customer({ phone: null, location: null }));
    expect(f).toEqual({ name: 'Ravi', phone: '', location: '' });
    expect(customerForm()).toEqual({ name: '', phone: '', location: '' });
    expect(customerProblem({ ...f, name: ' ' })).toMatch(/name/);
    expect(customerProblem({ ...f, phone: 'abc' })).toMatch(/Phone/);
    expect(customerProblem({ ...f, phone: '+91 98765 00011' })).toBeNull();
    expect(customerBody({ name: ' Ravi ', phone: ' ', location: ' Kota ' })).toEqual({ name: 'Ravi', phone: null, location: 'Kota' });
  });

  test('planting form keeps seed in grams', () => {
    const f = plantingForm(planting({ notes: 'n' }));
    expect(f).toMatchObject({ date: '2026-11-20', cropId: '1', zoneId: '10', method: 'OWN_SEED', status: 'GROWING', seedGrams: '120', saplings: '', note: 'n' });
    expect(plantingForm()).toMatchObject({ cropId: null, zoneId: null, method: null, status: null, seedGrams: '' });
    expect(plantingForm(planting({ zone: null, seedKg: null, saplings: 35 }))).toMatchObject({ zoneId: null, seedGrams: '', saplings: '35' });
    expect(plantingProblem({ ...f, cropId: null })).toMatch(/crop/);
    expect(plantingProblem({ ...f, seedGrams: 'x' })).toMatch(/Seed/);
    expect(plantingProblem({ ...f, saplings: '1.5' })).toMatch(/Plants/);
    expect(plantingProblem(f)).toBeNull();
    expect(plantingBody({ ...f, seedGrams: '0.2', saplings: '' })).toMatchObject({ seedKg: 0.001, saplings: null, notes: 'n' });
    expect(plantingBody({ ...f, seedGrams: '' })).toMatchObject({ seedKg: null });
  });

  test('tree form: tag required and free, species required', () => {
    const f = treeForm(tree());
    expect(f).toEqual({ tag: 'S-001', cropId: '40', zoneId: '10', taggedDate: '2026-09-01', health: 'HEALTHY', note: '' });
    expect(treeForm(tree({ zone: null, taggedDate: null, health: null, notes: 'x' }))).toMatchObject({ zoneId: null, taggedDate: '', health: null, note: 'x' });
    expect(treeForm()).toMatchObject({ tag: '', health: 'HEALTHY', cropId: null });
    const trees = [tree(), tree({ id: '10', tag: 'S-002' })];
    expect(treeProblem({ ...f, tag: ' ' }, trees)).toMatch(/tag/);
    expect(treeProblem({ ...f, tag: 's-002' }, trees, '9')).toMatch(/already used/);
    expect(treeProblem(f, trees, '9')).toBeNull();
    expect(treeProblem({ ...f, cropId: null }, trees, '9')).toMatch(/species/);
    expect(treeBody({ ...f, tag: ' S-3 ', taggedDate: '' })).toMatchObject({ tag: 'S-3', taggedDate: null, notes: null });
  });

  test('next tag follows the highest number', () => {
    expect(nextTag([tree({ tag: 'S-009' }), tree({ tag: 'S-047' }), tree({ tag: 'old' })])).toBe('S-048');
    expect(nextTag([tree({ tag: 'old' })])).toBe('');
    expect(nextTag([])).toBe('');
  });
});

describe('labels and roles', () => {
  test('labels', () => {
    expect(label(METHODS, 'NURSERY')).toBe('Nursery');
    expect(label(HEALTH, null)).toBeNull();
  });

  test('screens and edit rights follow permissions; the badge says which mode', () => {
    const farm = (role: string, permissions?: MemberFarm['permissions']): MemberFarm => ({ id: 'f', name: 'F', slug: 'f', role, permissions });
    const manager = farm('manager');
    expect(recordsAccess(manager)).toEqual({ sales: true, plantings: true, fixEntries: true, trees: true, expenses: true });
    expect([canSeeSales(manager), canSeePlantings(manager), canSeeTrees(manager)]).toEqual([true, true, true]);
    // Viewer preset: sees sales, plantings and trees, changes nothing there.
    const viewer = farm('viewer');
    expect(recordsAccess(viewer)).toEqual({ sales: false, plantings: false, fixEntries: false, trees: false, expenses: false });
    expect([canSeeSales(viewer), canSeePlantings(viewer), canSeeTrees(viewer)]).toEqual([true, true, true]);
    // Admin (office): none of these; a list saved by an older version changes nothing.
    const office = farm('office', ['field:write']);
    expect([canSeeSales(office), canSeePlantings(office), canSeeTrees(office)]).toEqual([false, false, false]);
    expect(recordsAccess(office)).toEqual({ sales: false, plantings: false, fixEntries: false, trees: false, expenses: false });
    expect(recordsAccess(null).sales).toBe(false);
    expect(modeBadge('admin')).toBeUndefined(); // old stored admin = Owner: no chip
    expect(modeBadge('owner')).toBeUndefined();
    expect(modeBadge('office')).toBe('Admin');
    expect(modeBadge('viewer')).toMatch(/Viewer/);
    expect(modeBadge('supervisor')).toMatch(/Manager/);
    expect(modeBadge(undefined)).toMatch(/Manager/);
  });
});

describe('sales summary', () => {
  const list = [
    sale({ id: 'a', saleDate: '2026-12-01', amountInr: 300 }),
    sale({ id: 'b', saleDate: '2026-11-15', amountInr: 100, quantityKg: null, crop: null, customer: { id: '8', name: 'Asha' } }),
    sale({ id: 'c', saleDate: '2025-05-01', amountInr: 50, customer: null }),
    sale({ id: 'd', saleDate: '2026-12-01', amountInr: 100 }),
  ];

  test('month filter: months with sales, newest first; opens on the last finished one', () => {
    const sales = ['2025-12-31', '2026-11-30T00:00:00.000Z', '2026-12-01', '2026-11-01'].map((saleDate, i) => sale({ id: String(i), saleDate }));
    expect(salesMonths(sales)).toEqual(['2026-12', '2026-11', '2025-12']);
    expect(salesInMonth(sales, '2026-11').map((s) => s.id)).toEqual(['1', '3']);
    expect(firstMonth(salesMonths(sales), now)).toBe('2026-11');
    expect(firstMonth(['2026-12'], now)).toBe('2026-12');
    expect(firstMonth([])).toBeNull();
  });

  test('period filter and totals by crop', () => {
    expect(salesInPeriod(list, 'month', now).map((s) => s.id)).toEqual(['a', 'd']);
    expect(salesInPeriod(list, 'all', now)).toHaveLength(4);
    const t = salesTotals(list);
    expect(t).toMatchObject({ amountInr: 550, quantityKg: 12, count: 4 });
    expect(t.byCrop.map((g) => g.label)).toEqual(['Okra', 'Other goods']);
    expect(t.byCrop[0].share).toBeCloseTo(450 / 550);
    // Price per kg only from sales that have kilograms: Okra ₹450 over 12 kg; Other goods has none.
    expect(t.byCrop.map((g) => g.perKg)).toEqual([37.5, null]);
    expect(salesTotals([]).byCrop).toEqual([]);
    expect(salesTotals([sale({ amountInr: 0 })]).byCrop[0].share).toBe(0);
    const tie = salesTotals([sale({ crop: { id: '2', name: 'Bean', localName: null }, amountInr: 5 }), sale({ amountInr: 5 })]);
    expect(tie.byCrop.map((g) => g.label)).toEqual(['Bean', 'Okra']);
  });

  test('per customer, regulars, most used, days', () => {
    expect(customerStats(list).get('7')).toEqual({ count: 2, amountInr: 400 });
    expect(regulars(list)).toEqual(['7', '8']);
    expect(mostUsed([{ k: 'x' }, { k: null }, { k: 'y' }, { k: 'y' }], (r) => r.k)).toEqual(['y', 'x']);
    expect(byDay(list, (s) => s.saleDate).map((g) => [g.day, g.rows.length])).toEqual([['2026-12-01', 1], ['2026-11-15', 1], ['2025-05-01', 1], ['2026-12-01', 1]]);
    expect(byDay([list[0], list[3]], (s) => s.saleDate)).toHaveLength(1);
  });
});

test("formatDateTime: the farm's clock (India), wherever the phone is", () => {
  const now = new Date('2026-12-03T00:00:00Z');
  const away = (iso: string) => (awayFromFarm(new Date(iso)) ? ' IST' : '');
  // 03:35 UTC is 9:05 AM in India; 19:00 UTC on 30 Nov is 12:30 AM on 1 Dec there.
  expect(formatDateTime('2026-12-01T03:35:00Z', now)).toBe(`1 Dec, 9:05 AM${away('2026-12-01T03:35:00Z')}`);
  expect(formatDateTime('2026-11-30T19:00:00Z', now)).toBe(`1 Dec, 12:30 AM${away('2026-11-30T19:00:00Z')}`);
  expect(formatDateTime('2025-06-01T10:15:00Z', now)).toBe(`1 Jun 2025, 3:45 PM${away('2025-06-01T10:15:00Z')}`);
  expect(formatDateTime('2026-12-01T06:30:00Z')).toMatch(/^1 Dec( 2026)?, 12:00 PM( IST)?$/);
});

test('formatDateTime: an evening entry in California shows the India time, with IST named', () => {
  // A farm no test machine sits in (UTC+14), so the phone is always away from it.
  setFarmZone('Pacific/Kiritimati');
  const t = '2026-12-01T07:14:00Z'; // 9:14 PM on 1 Dec at UTC+14
  expect(formatDateTime(t, new Date('2026-12-03T00:00:00Z'))).toBe(`1 Dec, 9:14 PM ${farmZoneName(new Date(t))}`);
  setFarmZone(null);
  // India from a phone on another zone: "IST".
  const spy = jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(480); // California (PST)
  expect(formatDateTime('2026-12-10T03:00:00Z', new Date('2026-12-10T03:00:00Z'))).toBe('10 Dec, 8:30 AM IST');
  spy.mockRestore();
});

test('formatDateTime: no zone named on a phone on the farm\'s own zone, or when the zone has no name', () => {
  setFarmZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(formatDateTime('2026-12-01T12:00:00Z', new Date('2026-12-03T00:00:00Z'))).toMatch(/^1 Dec, \d{1,2}:00 (AM|PM)$/);
  setFarmZone('Pacific/Kiritimati');
  const real = Intl.DateTimeFormat.prototype.formatToParts;
  const spy = jest.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(function (this: Intl.DateTimeFormat, d) {
    return this.resolvedOptions().timeZoneName ? [] : real.call(this, d);
  });
  expect(formatDateTime('2026-12-01T07:14:00Z', new Date('2026-12-03T00:00:00Z'))).toBe('1 Dec, 9:14 PM');
  spy.mockRestore();
  setFarmZone(null);
});

test("formatMomentDay: the farm's day of a moment", () => {
  // 20:00 UTC on 9 Dec is already 10 Dec in India.
  expect(formatMomentDay('2026-12-09T20:00:00Z', new Date('2026-12-10T00:00:00Z'))).toBe('10 Dec');
  expect(auditLine({ enteredByLabel: 'G', editedByLabel: null, createdAt: '2026-12-09T20:00:00Z' }, new Date('2026-12-10T00:00:00Z'))).toBe('Added by G · 10 Dec');
});
