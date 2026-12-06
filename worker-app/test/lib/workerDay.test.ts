import { workerDay, FIX_WINDOW_MS } from '../../src/lib/workerDay';
import { setCurrentLang } from '../../src/lib/lang';
import type { PendingEntry } from '../../src/lib/outbox';
import type { ActivityView, HarvestView } from '../../src/lib/types';

const now = new Date('2026-11-29T10:00:00Z').getTime();
const fresh = new Date(now - 60_000).toISOString();
const old = new Date(now - FIX_WINDOW_MS - 1).toISOString();

const work = (id: string, createdAt?: string): ActivityView => ({
  id, activityDate: '2026-11-29T00:00:00.000Z', description: null, clientId: `c${id}`, enteredByLabel: 'Ramesh', photos: [],
  lines: [{ id: `l${id}`, activityType: { id: '2', name: 'Weeding', localName: null }, zone: null, workerCount: 1, hoursEach: 2, labourHours: 2 }],
  labourHours: 2, createdAt,
});
const harvest = (id: string, createdAt?: string): HarvestView => ({
  id, harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: null }, weightKg: 4, quality: 'HIGH', notes: 'tender',
  clientId: `h${id}`, enteredByLabel: 'Ramesh', photos: [], createdAt,
});
const change = (kind: 'delete-work' | 'delete-harvest' | 'fix-harvest', id: string, extra = {}, stuck = false): PendingEntry => ({
  kind, id, payload: { clientId: `x${id}`, ...extra }, photos: [], queuedAt: '2026-11-29T09:00:00Z', stuck, lastError: stuck ? 'Not yours' : undefined,
});
const day = (pending: PendingEntry[], w = [work('1', fresh), work('2', old)], h = [harvest('5', fresh), harvest('6')]) =>
  workerDay({ pending, work: w, harvests: h, today: '2026-11-29', now });

test('entries saved less than 24 hours ago can be fixed; older ones and old saved copies cannot', () => {
  const d = day([]);
  const fixable = Object.fromEntries(d.today.map((i) => [i.key, i.fixable]));
  expect(fixable).toEqual({ 'work:1': true, 'work:2': false, 'harvest:5': true, 'harvest:6': false });
  expect(d.today.find((i) => i.key === 'harvest:5')?.harvest).toEqual({ weightKg: 4, quality: 'HIGH', notes: 'tender' });
  expect(d.hours).toBe(4);
  expect(d.kg).toBe(8);
});

test('without `now`, the clock decides', () => {
  const d = workerDay({ pending: [], work: [work('1', new Date().toISOString())], harvests: [], today: '2026-11-29' });
  expect(d.today[0].fixable).toBe(true);
});

test('a waiting delete hides the entry and its hours/kg at once', () => {
  const d = day([change('delete-work', '1'), change('delete-harvest', '6')]);
  expect(d.today.map((i) => i.key)).toEqual(['work:2', 'harvest:5']);
  expect(d.hours).toBe(2);
  expect(d.kg).toBe(4);
});

test('a waiting harvest fix shows the new numbers, marked waiting, and can\'t be fixed again until sent', () => {
  const d = day([change('fix-harvest', '5', { weightKg: 2.5, quality: null, notes: null }), change('fix-harvest', '6', {})]);
  const five = d.today.find((i) => i.key === 'harvest:5');
  expect(five).toEqual(expect.objectContaining({ amount: '2.5 kg', state: 'waiting', changing: true, note: null, details: [] }));
  const six = d.today.find((i) => i.key === 'harvest:6');
  expect(six).toEqual(expect.objectContaining({ amount: '4 kg', note: 'tender', details: ['Grade: High'] }));
  expect(d.kg).toBe(6.5);
});

test('a refused fix shows as its own card so it can be removed; it changes nothing', () => {
  const d = day([change('delete-work', '1', {}, true), change('fix-harvest', '5', { weightKg: 1 }, true), change('delete-harvest', '6', {}, true)]);
  const refused = d.today.filter((i) => i.state === 'refused');
  expect(refused.map((i) => [i.title, i.kind, i.error, i.date])).toEqual([
    ['Delete', 'work', 'Not yours', '2026-11-29'],
    ['Harvest fix', 'harvest', 'Not yours', '2026-11-29'],
    ['Delete', 'harvest', 'Not yours', '2026-11-29'],
  ]);
  expect(d.hours).toBe(4);
  expect(d.kg).toBe(8);
});

test('a sent entry with photos and no lines is a "Photo update"; without photos a "Note"', () => {
  const photoOnly = { ...work('p'), lines: [], labourHours: 0, photos: [{ url: 'https://p/1.jpg', caption: 'Okra Field' }] };
  const noteOnly = { ...work('n'), lines: [], labourHours: 0, description: 'Rain' };
  const day = workerDay({ pending: [], work: [photoOnly, noteOnly], harvests: [], today: '2026-11-29' });
  expect(day.today.map((d) => d.title)).toEqual(expect.arrayContaining(['Photo update', 'Note']));
});

test('a phone set to Hindi shows Hindi work names and labels; English or Both keep the short English title', () => {
  const hindiWork = { ...work('h', fresh), lines: [{ ...work('h').lines[0], activityType: { id: '2', name: 'Weeding', localName: 'निराई' } }] };
  const photoOnly = { ...work('p'), lines: [], labourHours: 0, photos: [{ url: 'https://p/1.jpg', caption: null }] };
  const noteOnly = { ...work('n'), lines: [], labourHours: 0, description: 'Rain' };
  const plain = work('e');
  const show = () => workerDay({ pending: [], work: [hindiWork, photoOnly, noteOnly, plain], harvests: [harvest('5', fresh)], today: '2026-11-29', now });
  setCurrentLang('hi');
  const hi = show();
  expect(hi.today.find((i) => i.key === 'work:h')).toEqual(expect.objectContaining({ title: 'निराई', details: ['निराई · 1 × 2 h'] }));
  // No Hindi name: the English one.
  expect(hi.today.find((i) => i.key === 'work:e')?.title).toBe('Weeding');
  expect(hi.today.map((i) => i.title)).toEqual(expect.arrayContaining(['फोटो भेजें', 'टिप्पणी']));
  expect(hi.today.find((i) => i.key === 'harvest:5')?.details).toEqual(['गुणवत्ता: बढ़िया']);
  setCurrentLang('both');
  expect(show().today.find((i) => i.key === 'work:h')?.title).toBe('Weeding');
});

test('a task marked done on the phone is not a work entry of the day', () => {
  const done = { kind: 'task-done', id: '5', label: 'Fix', payload: { clientId: 't1', doneOn: '2026-11-29' }, photos: [], queuedAt: '2026-11-29T09:00:00Z' } as PendingEntry;
  expect(day([done]).today.map((i) => i.key)).toEqual(day([]).today.map((i) => i.key));
});
