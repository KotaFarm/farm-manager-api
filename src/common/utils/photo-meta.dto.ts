import { IsISO8601, IsNumber, IsOptional, Max, Min } from 'class-validator';

/**
 * When and where a photo was taken, sent by the phone with each photo
 * (from the photo's EXIF data for gallery picks, or the moment and place of
 * the shot for camera photos). All optional: old phones send none.
 */
export class PhotoMetaInput {
  /** When the photo was taken, ISO 8601 with time zone, e.g. "2026-12-01T09:14:22+05:30". */
  @IsOptional()
  @IsISO8601({ strict: true })
  takenAt?: string;

  /** Where it was taken. Sent together with `longitude`. */
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

/** Photos dated before this are wrong camera clocks, not farm photos. */
const EARLIEST = Date.UTC(2000, 0, 1);
/** A phone clock a little ahead is fine; a day ahead is a wrong clock. */
const AHEAD_MS = 24 * 60 * 60 * 1000;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** What gets stored: a believable date (else null), and a place only when both halves came. */
export function photoMeta(p: PhotoMetaInput, now: number = Date.now()) {
  const t = p.takenAt ? Date.parse(p.takenAt) : NaN;
  const takenAt = t >= EARLIEST && t <= now + AHEAD_MS ? new Date(t) : null;
  const place = typeof p.latitude === 'number' && typeof p.longitude === 'number' && !(p.latitude === 0 && p.longitude === 0);
  return { takenAt, latitude: place ? round6(p.latitude!) : null, longitude: place ? round6(p.longitude!) : null };
}
