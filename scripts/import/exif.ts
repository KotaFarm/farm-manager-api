/**
 * When and where a photo was taken, read from a JPEG's EXIF block (no
 * dependency: just the few tags we need). Used by the AppSheet imports when
 * they upload a photo, and by `npm run photos:dates` for photos already
 * stored. AppSheet keeps camera originals, so their EXIF is intact; photos
 * sent from the app were shrunk on the phone and carry none (the app sends
 * the date itself).
 */
export interface ExifMeta {
  takenAt: Date | null;
  latitude: number | null;
  longitude: number | null;
}

/** The farm's zone, for cameras that wrote no offset (Kovana is in India). */
export const DEFAULT_OFFSET = '+05:30';

const NONE: ExifMeta = { takenAt: null, latitude: null, longitude: null };

/** The TIFF block inside a JPEG's APP1 "Exif" segment, or null. */
function tiffBlock(b: Buffer): Buffer | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF before it
    const len = b.readUInt16BE(i + 2);
    if (marker === 0xe1 && b.toString('latin1', i + 4, i + 10) === 'Exif\0\0') return b.subarray(i + 10, Math.min(b.length, i + 2 + len));
    i += 2 + len;
  }
  return null;
}

interface Entry {
  type: number;
  count: number;
  /** Where the value is (inline or at its offset). */
  at: number;
}

function reader(t: Buffer) {
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const ifd = (offset: number): Map<number, Entry> => {
    const out = new Map<number, Entry>();
    if (offset < 8 || offset + 2 > t.length) return out;
    const n = u16(offset);
    for (let k = 0; k < n; k++) {
      const e = offset + 2 + k * 12;
      if (e + 12 > t.length) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const bytes = (SIZE[type] ?? 1) * count;
      out.set(u16(e), { type, count, at: bytes <= 4 ? e + 8 : u32(e + 8) });
    }
    return out;
  };
  const ascii = (e: Entry | undefined) => (e && e.type === 2 && e.at + e.count <= t.length ? t.toString('latin1', e.at, e.at + e.count).replace(/\0.*$/s, '') : undefined);
  const rationals = (e: Entry | undefined) => {
    if (!e || e.type !== 5 || e.at + 8 * e.count > t.length) return undefined;
    return Array.from({ length: e.count }, (_, k) => u32(e.at + 8 * k) / u32(e.at + 8 * k + 4));
  };
  const long = (e: Entry | undefined) => (e && (e.type === 4 || e.type === 3) ? (e.type === 4 ? u32(e.at) : u16(e.at)) : undefined);
  return { ifd, ascii, rationals, long, first: u32(4) };
}

function coordinate(parts: number[] | undefined, ref: string | undefined, negative: string, max: number): number | null {
  if (!parts?.length || parts.some((n) => !Number.isFinite(n))) return null;
  const n = parts.slice(0, 3).reduce((sum, p, k) => sum + p / 60 ** k, 0);
  const signed = ref?.toUpperCase().startsWith(negative) ? -n : n;
  return Math.abs(signed) <= max ? Math.round(signed * 1e6) / 1e6 : null;
}

export function exifFromJpeg(bytes: Buffer, defaultOffset = DEFAULT_OFFSET): ExifMeta {
  const t = tiffBlock(bytes);
  if (!t || t.length < 8) return NONE;
  const r = reader(t);
  const ifd0 = r.ifd(r.first);
  const exif = r.ifd(r.long(ifd0.get(0x8769)) ?? 0);
  const gps = r.ifd(r.long(ifd0.get(0x8825)) ?? 0);

  let takenAt: Date | null = null;
  const raw = r.ascii(exif.get(0x9003)) ?? r.ascii(exif.get(0x9004)) ?? r.ascii(ifd0.get(0x0132));
  const m = raw ? /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw) : null;
  if (m) {
    const off = r.ascii(exif.get(0x9011)) ?? r.ascii(exif.get(0x9010));
    const zone = off && /^[+-]\d{2}:\d{2}$/.test(off) ? off : defaultOffset;
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`);
    takenAt = Number.isNaN(d.getTime()) || d.getTime() < Date.UTC(2000, 0, 1) ? null : d;
  }
  const latitude = coordinate(r.rationals(gps.get(2)), r.ascii(gps.get(1)), 'S', 90);
  const longitude = coordinate(r.rationals(gps.get(4)), r.ascii(gps.get(3)), 'W', 180);
  const place = latitude !== null && longitude !== null && !(latitude === 0 && longitude === 0);
  return { takenAt, latitude: place ? latitude : null, longitude: place ? longitude : null };
}
