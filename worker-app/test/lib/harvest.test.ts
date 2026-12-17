import { setCurrentLang } from '../../src/lib/lang';
import {
  BIG_KG,
  buildHarvestPayload,
  kgLooksHigh,
  kgWarning,
  pressKg,
  usualKg,
  formatKg,
  formatKgShort,
  gradeLabel,
  harvestProblem,
  parseKg,
  periodStart,
  sameDayTwin,
  twinWarning,
  yesterdayISO,
} from '../../src/lib/harvest';

test('the kg pad: one point, two decimals, no leading zero, never above the maximum', () => {
  const type = (keys: string[]) => keys.reduce((t, k) => pressKg(t, k as Parameters<typeof pressKg>[1]), '');
  expect(type(['1', '2', '.', '5'])).toBe('12.5');
  expect(type(['.', '5'])).toBe('0.5');
  expect(type(['0', '7'])).toBe('7');
  expect(type(['1', '.', '.', '2', '5', '9'])).toBe('1.25');
  expect(type(['9', '9', '9', '9', '9'])).toBe('9999');
  expect(type(['1', '0', '0', '0', '0'])).toBe('10000');
  expect(type(['4', '2', 'back'])).toBe('4');
  expect(type(['back'])).toBe('');
});

test("a crop's usual kg is the median of its latest weights", () => {
  const uses = [
    { cropId: 'a', kg: 4 },
    { cropId: 'b', kg: 100 },
    { cropId: 'a' },
    { cropId: 'a', kg: 6 },
    { cropId: 'a', kg: 5 },
  ];
  expect(usualKg(uses, 'a')).toBe(5);
  expect(usualKg(uses.slice(0, 2), 'a')).toBe(4);
  expect(usualKg([{ cropId: 'a', kg: 4 }, { cropId: 'a', kg: 7 }], 'a')).toBe(5.5);
  expect(usualKg(uses, 'c')).toBeNull();
  // Only the latest 10 count.
  const many = [...Array(10).fill({ cropId: 'a', kg: 2 }), ...Array(20).fill({ cropId: 'a', kg: 50 })];
  expect(usualKg(many, 'a')).toBe(2);
});

test('a weight far above usual (or above BIG_KG with no history) looks high, with a warning', () => {
  expect(kgLooksHigh(15, 5)).toBe(false);
  expect(kgLooksHigh(16, 5)).toBe(true);
  expect(kgLooksHigh(10, 1)).toBe(true);
  expect(kgLooksHigh(6, 1)).toBe(false);
  expect(kgLooksHigh(BIG_KG, null)).toBe(false);
  expect(kgLooksHigh(BIG_KG + 1, null)).toBe(true);
  expect(kgWarning(null, 5)).toBeNull();
  expect(kgWarning(10, 5)).toBeNull();
  setCurrentLang('en');
  expect(kgWarning(42, 6)).toBe('Usually about 6 kg. 42 kg is a lot: check the scale.');
  expect(kgWarning(60, null)).toBe('60 kg is a lot: check the scale.');
  setCurrentLang('both');
});

test('reads typed weights, including a comma decimal', () => {
  expect(parseKg('2.5')).toBe(2.5);
  expect(parseKg(' 2,5 ')).toBe(2.5);
  expect(parseKg('.5')).toBe(0.5);
  expect(parseKg('3.')).toBe(3);
  expect(parseKg('0.175')).toBe(0.18);
  expect(parseKg('')).toBeNull();
  expect(parseKg('abc')).toBeNull();
  expect(parseKg('0')).toBeNull();
  expect(parseKg('20000')).toBeNull();
});

test('labels', () => {
  expect(formatKg(2.5)).toBe('2.5 kg');
  expect(formatKg(0.1 + 0.2)).toBe('0.3 kg');
  expect(formatKgShort(91.74)).toBe('91.7 kg');
  expect(formatKgShort(17)).toBe('17 kg');
  expect(gradeLabel('MEDIUM')).toBe('Medium');
  expect(gradeLabel(null)).toBeNull();
});

test('dates and periods', () => {
  expect(yesterdayISO(new Date(2026, 11, 1))).toBe('2026-11-30');
  expect(typeof yesterdayISO()).toBe('string');
  const now = new Date(2026, 10, 29);
  expect(periodStart('month', now)).toBe('2026-11-01');
  expect(periodStart('year', now)).toBe('2026-01-01');
  expect(periodStart('all', now)).toBeUndefined();
  expect(periodStart('month')).toMatch(/^\d{4}-\d{2}-01$/);
});

test('says what is missing before saving', () => {
  expect(harvestProblem({ cropId: null, kg: 2 })).toMatch(/Pick the crop/);
  expect(harvestProblem({ cropId: '17', kg: null })).toMatch(/Enter the weight/);
  expect(harvestProblem({ cropId: '17', kg: 2 })).toBeNull();
});

test('builds the API request; grade and note only when given', () => {
  const base = { clientId: 'c1', date: '2026-11-29', cropId: '17', kg: 2.5 };
  expect(buildHarvestPayload({ ...base, grade: null, note: '  ' })).toEqual({
    harvestDate: '2026-11-29', clientId: 'c1', cropId: '17', weightKg: 2.5,
  });
  expect(buildHarvestPayload({ ...base, grade: 'HIGH', note: ' fresh ' })).toEqual({
    harvestDate: '2026-11-29', clientId: 'c1', cropId: '17', weightKg: 2.5, quality: 'HIGH', notes: 'fresh',
  });
});

test('sameDayTwin finds a harvest of the same crop, day and about the same kg', () => {
  const uses = [
    { cropId: '17', date: '2026-11-29T00:00:00.000Z', kg: 5 },
    { cropId: '15', date: '2026-11-29', kg: 3 },
    { cropId: '15', date: '2026-11-29' }, // a pick with no weight
  ];
  expect(sameDayTwin(uses, { cropId: '17', date: '2026-11-29', kg: 5.8 })?.kg).toBe(5);
  expect(sameDayTwin(uses, { cropId: '17', date: '2026-11-29', kg: 7 })).toBeNull(); // a second picking
  expect(sameDayTwin(uses, { cropId: '17', date: '2026-11-28', kg: 5 })).toBeNull(); // another day
  expect(sameDayTwin(uses, { cropId: '15', date: '2026-11-29', kg: 3.2 })?.kg).toBe(3);
  expect(sameDayTwin(uses, { cropId: '9', date: '2026-11-29', kg: 3 })).toBeNull();
  // Small weights: within 0.2 kg.
  expect(sameDayTwin([{ cropId: '1', date: '2026-11-29', kg: 0.5 }], { cropId: '1', date: '2026-11-29', kg: 0.7 })?.kg).toBe(0.5);
});

test('twinWarning names the day, in English and Hindi', () => {
  expect(twinWarning(5, 'today')).toEqual(['5 kg of this crop is already saved today. Is this a new harvest?', 'इस फसल का 5 किलो आज पहले से सेव है। क्या यह नई तुड़ाई है?']);
  expect(twinWarning(5, 'yesterday')[0]).toMatch(/saved yesterday/);
  expect(twinWarning(5, 'yesterday')[1]).toMatch(/कल/);
  expect(twinWarning(5, '27 Nov')[0]).toMatch(/saved for 27 Nov/);
});

test('twinWarning names who saved the other one', () => {
  expect(twinWarning(5, 'today', 'Prabha')).toEqual([
    'Prabha has already saved 5 kg of this crop today. Is this a new harvest?',
    'Prabha ने आज इस फसल का 5 किलो पहले से सेव किया है। क्या यह नई तुड़ाई है?',
  ]);
  expect(sameDayTwin([{ cropId: '1', date: '2026-11-29', kg: 5, by: 'Prabha' }], { cropId: '1', date: '2026-11-29', kg: 5 })?.by).toBe('Prabha');
});
