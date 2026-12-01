import {
  addKg,
  buildHarvestPayload,
  formatKg,
  gradeLabel,
  harvestProblem,
  parseKg,
  periodStart,
  yesterdayISO,
} from '../../src/lib/harvest';

test('quick weight steps stay between 0 and the maximum', () => {
  expect(addKg(0, 0.1)).toBe(0.1);
  expect(addKg(0.2, 0.1)).toBe(0.3);
  expect(addKg(9999, 5)).toBe(10000);
  expect(addKg(0, -1)).toBe(0);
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
