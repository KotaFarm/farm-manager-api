/**
 * The farm's clock. Every day and time in the app is the farm's (India,
 * IST), wherever the phone is (Gagan, Dec 2026: "Timezone has to be IST
 * where the farm is. Everywhere. Even if I make an entry."). Entry days
 * ("today", yesterday, the day a harvest or sale is saved for) and clock
 * times (9:14 PM) are both read on the farm's clock; the phone's own zone
 * never decides anything. When the phone isn't on the farm's zone, times
 * name it ("9:14 PM IST", `formatDateTime`) so nobody takes them for local.
 */

/** Every farm so far is in India; the API sends each farm's own zone (`timezone`). */
export const DEFAULT_FARM_ZONE = 'Asia/Kolkata';
const INDIA_OFFSET_MIN = 330;

let zone = DEFAULT_FARM_ZONE;

/** Use this farm's time zone from now on (the signed-in farm; missing = India). */
export function setFarmZone(tz: string | null | undefined): void {
  zone = tz && validZone(tz) ? tz : DEFAULT_FARM_ZONE;
}

export function farmZone(): string {
  return zone;
}

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutes the zone is ahead of UTC at that moment (India: 330, no summer time). */
export function zoneOffsetMinutes(at: Date, tz: string = zone): number {
  if (tz === DEFAULT_FARM_ZONE) return INDIA_OFFSET_MIN;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const part = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const n = (type: string) => Number(part[type]);
  // Two-digit year: the zone's year is the UTC year or one either side.
  const year = at.getUTCFullYear() + (n('year') - (at.getUTCFullYear() % 100));
  const asUtc = Date.UTC(year, n('month') - 1, n('day'), n('hour') % 24, n('minute'));
  return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The farm's calendar day at that moment, as YYYY-MM-DD. */
export function farmDayOf(at: Date, tz: string = zone): string {
  const c = farmClock(at, tz);
  return `${c.year}-${pad(c.month)}-${pad(c.day)}`;
}

/** Whether the phone's clock is in a different zone from the farm's at that moment. */
export function awayFromFarm(at: Date, tz: string = zone): boolean {
  return -at.getTimezoneOffset() !== zoneOffsetMinutes(at, tz);
}

/** The farm's clock at that moment: its calendar day and time of day. */
export function farmClock(at: Date, tz: string = zone): { year: number; month: number; day: number; hour: number; minute: number } {
  const d = new Date(at.getTime() + zoneOffsetMinutes(at, tz) * 60_000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/** The farm zone's short name at that moment ("IST", "PST"), or null if it can't tell. */
export function farmZoneName(at: Date, tz: string = zone): string | null {
  if (tz === DEFAULT_FARM_ZONE) return 'IST';
  const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? null;
}
