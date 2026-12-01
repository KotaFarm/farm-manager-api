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

  test("today's date uses the phone's local calendar", () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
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
