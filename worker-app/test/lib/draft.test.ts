import {
  MAX_HOURS,
  MAX_WORKERS,
  MIN_HOURS,
  buildPayload,
  labourHours,
  lineFrom,
  round2,
  stepHours,
  stepWorkers,
  todayISO,
  totalLabourHours,
} from '../../src/lib/draft';
import { LONG_HOURS, MANY_WORKERS, sameAsLabel, usableLines, workLabel, workLooksOdd } from '../../src/lib/draft';

describe('draft rules', () => {
  test('labour-hours are people × hours, rounded', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(labourHours({ workerCount: 2, hoursEach: 3 })).toBe(6);
    expect(totalLabourHours([{ workerCount: 2, hoursEach: 3 }, { workerCount: 1, hoursEach: 1.5 }])).toBe(7.5);
    expect(totalLabourHours([])).toBe(0);
  });

  test('steppers stay within sensible limits', () => {
    expect(stepWorkers(1, -1)).toBe(1);
    expect(stepWorkers(1, 1)).toBe(2);
    expect(stepWorkers(MAX_WORKERS, 1)).toBe(MAX_WORKERS);
    expect(stepHours(2, 1)).toBe(2.5);
    expect(stepHours(MIN_HOURS, -1)).toBe(MIN_HOURS);
    expect(stepHours(MAX_HOURS, 1)).toBe(MAX_HOURS);
  });

  test('a line needs an activity; the zone is optional', () => {
    expect(lineFrom({ activityTypeId: null, zoneId: '7', workerCount: 1, hoursEach: 1 })).toBeNull();
    expect(lineFrom({ activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3 })).toEqual({
      activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3,
    });
    expect(lineFrom({ activityTypeId: '2', zoneId: null, workerCount: 1, hoursEach: 1 })).toEqual({
      activityTypeId: '2', workerCount: 1, hoursEach: 1,
    });
  });

  test("today's date is the farm's (India) day, wherever the phone is", () => {
    // 6 PM in California on 5 Jan is already 6 Jan on the farm.
    expect(todayISO(new Date('2026-01-06T02:00:00Z'))).toBe('2026-01-06');
    expect(todayISO(new Date('2026-01-05T18:29:00Z'))).toBe('2026-01-05');
    expect(todayISO(new Date('2026-01-05T18:30:00Z'))).toBe('2026-01-06');
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('payload: trims the note, adds location only when known', () => {
    const lines = [{ activityTypeId: '2', workerCount: 1, hoursEach: 1 }];
    expect(buildPayload({ clientId: 'c1', date: '2026-11-29', lines, note: '  ', location: null })).toEqual({
      activityDate: '2026-11-29', clientId: 'c1', lines,
    });
    expect(
      buildPayload({ clientId: 'c1', date: '2026-11-29', lines, note: ' done ', location: { latitude: 1, longitude: 2 } }),
    ).toEqual({ activityDate: '2026-11-29', clientId: 'c1', lines, description: 'done', latitude: 1, longitude: 2 });
  });
});

test('same-as label: earlier today, yesterday, or the day', () => {
  const day = (d: string) => `day ${d}`;
  expect(sameAsLabel('2026-11-29', '2026-11-29', '2026-11-28', day)).toEqual({ en: 'Same as earlier today', hi: 'आज पहले जैसा' });
  expect(sameAsLabel('2026-11-28', '2026-11-29', '2026-11-28', day)).toEqual({ en: 'Same as yesterday', hi: 'कल जैसा' });
  expect(sameAsLabel('2026-11-20', '2026-11-29', '2026-11-28', day)).toEqual({ en: 'Same as day 2026-11-20', hi: 'पिछली बार जैसा' });
});

test('usable lines drop missing work and missing fields', () => {
  const catalog = { activityTypes: [{ id: '1' }], zones: [{ id: '7' }] };
  expect(
    usableLines(
      [
        { activityTypeId: '1', zoneId: '7', workerCount: 1, hoursEach: 1 },
        { activityTypeId: '1', zoneId: '8', workerCount: 1, hoursEach: 1 },
        { activityTypeId: '1', workerCount: 1, hoursEach: 1 },
        { activityTypeId: '2', workerCount: 1, hoursEach: 1 },
      ],
      catalog,
    ),
  ).toEqual([
    { activityTypeId: '1', zoneId: '7', workerCount: 1, hoursEach: 1 },
    { activityTypeId: '1', workerCount: 1, hoursEach: 1 },
    { activityTypeId: '1', workerCount: 1, hoursEach: 1 },
  ]);
});

test('work label', () => {
  expect(workLabel([{ activityTypeId: '1', zoneId: '7', workerCount: 1, hoursEach: 1 }, { activityTypeId: '2', workerCount: 1, hoursEach: 1 }], (id) => `T${id}`, (id) => (id ? `Z${id}` : undefined))).toBe('T1 · Z7, T2');
});

test('very long days or many people look odd', () => {
  expect(workLooksOdd([{ workerCount: 1, hoursEach: 8 }])).toBe(false);
  expect(workLooksOdd([{ workerCount: 1, hoursEach: 8 }, { workerCount: 1, hoursEach: LONG_HOURS }])).toBe(true);
  expect(workLooksOdd([{ workerCount: MANY_WORKERS, hoursEach: 1 }])).toBe(true);
  expect(workLooksOdd([])).toBe(false);
});
