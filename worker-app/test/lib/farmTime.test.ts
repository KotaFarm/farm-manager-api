import { DEFAULT_FARM_ZONE, awayFromFarm, farmClock, farmDayOf, farmZone, farmZoneName, setFarmZone, zoneOffsetMinutes } from '../../src/lib/farmTime';
import { todayISO } from '../../src/lib/draft';
import { yesterdayISO } from '../../src/lib/harvest';

afterEach(() => setFarmZone(null));

test('India by default; a farm sets its own zone; unknown zones fall back to India', () => {
  expect(farmZone()).toBe(DEFAULT_FARM_ZONE);
  setFarmZone('America/Los_Angeles');
  expect(farmZone()).toBe('America/Los_Angeles');
  setFarmZone('Not/AZone');
  expect(farmZone()).toBe(DEFAULT_FARM_ZONE);
  setFarmZone(undefined);
  expect(farmZone()).toBe(DEFAULT_FARM_ZONE);
});

test('India is 5:30 ahead all year; other zones follow summer time', () => {
  expect(zoneOffsetMinutes(new Date('2026-07-01T00:00:00Z'))).toBe(330);
  expect(zoneOffsetMinutes(new Date('2026-01-15T12:00:00Z'), 'America/Los_Angeles')).toBe(-480);
  expect(zoneOffsetMinutes(new Date('2026-07-15T12:00:00Z'), 'America/Los_Angeles')).toBe(-420);
  expect(zoneOffsetMinutes(new Date('2026-07-15T12:00:00Z'), 'UTC')).toBe(0);
  // Across New Year: still 31 Dec in California, already 1 Jan in Tokyo.
  expect(zoneOffsetMinutes(new Date('2027-01-01T02:00:00Z'), 'America/Los_Angeles')).toBe(-480);
  expect(zoneOffsetMinutes(new Date('2026-12-31T20:00:00Z'), 'Asia/Tokyo')).toBe(540);
  expect(farmDayOf(new Date('2026-12-31T20:00:00Z'), 'Asia/Tokyo')).toBe('2027-01-01');
});

test("an evening entry in California lands on the farm's day", () => {
  // 7 PM on 9 Dec in California = 8:30 AM on 10 Dec in India.
  const californiaEvening = new Date('2026-12-10T03:00:00Z');
  expect(farmDayOf(californiaEvening)).toBe('2026-12-10');
  expect(todayISO(californiaEvening)).toBe('2026-12-10');
  expect(yesterdayISO(californiaEvening)).toBe('2026-12-09');
  expect(farmDayOf(californiaEvening, 'America/Los_Angeles')).toBe('2026-12-09');
  // A farm in California counts its own day.
  setFarmZone('America/Los_Angeles');
  expect(todayISO(californiaEvening)).toBe('2026-12-09');
});

test("whether the phone is away from the farm's zone, and the farm zone's name", () => {
  const at = new Date('2026-12-10T03:00:00Z');
  setFarmZone('Pacific/Kiritimati');
  expect(awayFromFarm(at)).toBe(true);
  expect(farmZoneName(at)).toEqual(expect.any(String));
  setFarmZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(awayFromFarm(at)).toBe(false);
  setFarmZone(null);
  expect(farmZoneName(at)).toBe('IST');
  const spy = jest.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([]);
  expect(farmZoneName(at, 'America/Los_Angeles')).toBeNull();
  spy.mockRestore();
});

test("the farm's clock: India's day and time, whatever the phone's zone", () => {
  setFarmZone(null);
  // 7 PM on 9 Dec in California is 8:30 AM on 10 Dec in India.
  expect(farmClock(new Date('2026-12-10T03:00:00Z'))).toEqual({ year: 2026, month: 12, day: 10, hour: 8, minute: 30 });
  expect(farmClock(new Date('2026-12-10T03:00:00Z'), 'America/Los_Angeles')).toEqual({ year: 2026, month: 12, day: 9, hour: 19, minute: 0 });
});
