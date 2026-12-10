/**
 * The farm's clock. Entry days ("today", yesterday, the day a harvest or
 * sale is saved for) are counted in the farm's time zone, wherever the
 * phone is: Gagan uses the app from California while the farm is in India,
 * and an entry made there in the evening must land on the farm's day, not
 * California's. Clock times (9:14 PM) are shown in the phone's own zone,
 * with the zone named when it isn't the farm's (`formatDateTime`).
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
  const d = new Date(at.getTime() + zoneOffsetMinutes(at, tz) * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Whether the phone's clock is in a different zone from the farm's at that moment. */
export function awayFromFarm(at: Date, tz: string = zone): boolean {
  return -at.getTimezoneOffset() !== zoneOffsetMinutes(at, tz);
}

/** The phone's short zone name at that moment ("PST", "GMT-8"), or null if it can't tell. */
export function phoneZoneName(at: Date): string | null {
  const part = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? null;
}
