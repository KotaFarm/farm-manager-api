/**
 * When and where a photo was taken, read from its EXIF data (what
 * expo-image-picker gives with `exif: true`). Phones shape it differently:
 * Android gives flat tags (`DateTimeOriginal`, `GPSLatitude` as a number or
 * "25/1,10/1,48/1" degrees, `GPSLatitudeRef`), iOS nests them (`{Exif}`,
 * `{GPS}` with `Latitude` / `LatitudeRef`). Anything missing or odd is left out.
 */
export interface PhotoMeta {
  /** ISO 8601 with the time zone, e.g. "2026-12-01T09:14:22+05:30". */
  takenAt?: string;
  latitude?: number;
  longitude?: number;
}

type Exif = Record<string, unknown>;

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-01T09:14:22+05:30" for a moment, in the phone's own time zone. */
export function localIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function pick(exif: Exif, keys: string[]): unknown {
  for (const k of keys) {
    const v = exif[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/** EXIF "2026:12:01 09:14:22" (+ "+05:30" when the camera wrote one) → ISO; else undefined. */
function takenAt(exif: Exif, nested: Exif): string | undefined {
  const raw = pick(exif, ['DateTimeOriginal', 'DateTimeDigitized']) ?? pick(nested, ['DateTimeOriginal', 'DateTimeDigitized']) ?? pick(exif, ['DateTime']);
  const m = typeof raw === 'string' ? /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw) : null;
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s] = m;
  const off = pick(exif, ['OffsetTimeOriginal', 'OffsetTime']) ?? pick(nested, ['OffsetTimeOriginal', 'OffsetTime']);
  if (typeof off === 'string' && /^[+-]\d{2}:\d{2}$/.test(off)) return `${y}-${mo}-${d}T${h}:${mi}:${s}${off}`;
  // No zone written: the camera's clock is the phone's, so use the phone's zone.
  return localIso(new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)));
}

/** 25.18, "25.18", "25/1,10/1,48/1" or [25, 10, 48] → decimal degrees. */
function degrees(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  const nums = parts.map((p) => {
    if (typeof p === 'number') return p;
    const [a, b] = String(p).split('/').map(Number);
    return b === undefined ? a : a / b;
  });
  if (!nums.length || nums.some((n) => !Number.isFinite(n))) return undefined;
  return nums.slice(0, 3).reduce((sum, n, i) => sum + n / 60 ** i, 0);
}

function coordinate(value: unknown, ref: unknown, negative: string, max: number): number | undefined {
  const n = degrees(value);
  if (n === undefined) return undefined;
  const signed = typeof ref === 'string' && ref.toUpperCase().startsWith(negative) ? -Math.abs(n) : n;
  return Math.abs(signed) <= max ? Math.round(signed * 1e6) / 1e6 : undefined;
}

export function exifMeta(exif: Exif | null | undefined): PhotoMeta {
  if (!exif || typeof exif !== 'object') return {};
  const nestedExif = (exif['{Exif}'] ?? {}) as Exif;
  const gps = (exif['{GPS}'] ?? {}) as Exif;
  const out: PhotoMeta = {};
  const when = takenAt(exif, nestedExif);
  if (when) out.takenAt = when;
  const lat = coordinate(pick(exif, ['GPSLatitude']) ?? gps.Latitude, pick(exif, ['GPSLatitudeRef']) ?? gps.LatitudeRef, 'S', 90);
  const lng = coordinate(pick(exif, ['GPSLongitude']) ?? gps.Longitude, pick(exif, ['GPSLongitudeRef']) ?? gps.LongitudeRef, 'W', 180);
  if (lat !== undefined && lng !== undefined && !(lat === 0 && lng === 0)) {
    out.latitude = lat;
    out.longitude = lng;
  }
  return out;
}
