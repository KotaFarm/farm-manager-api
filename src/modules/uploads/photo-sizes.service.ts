import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { runLater } from '../notifications/background';

/**
 * Smaller copies of farm photos, so a screen of tiles doesn't download
 * full camera photos (imported AppSheet originals are 3-7 MB each).
 *
 * `GET /v1/photos?…&w=400` asks for one: 400 tiles, 1280 the full-screen
 * viewer, 1024 the farm health report's AI look (see `farm-health`), 1600
 * the viewer of app versions before Dec 2026. The first time, the API reads
 * the original from the private bucket, shrinks it with sharp and keeps the
 * copy in the same bucket under `sizes/<w>/<path>` (outside every farm's
 * folder, so no photo link can ever name it directly). Later asks read that
 * copy. The answer is the image itself, not a redirect, so its address stays
 * the same all week and phones (and Vercel's edge) keep it.
 *
 * Making a tile from an original also makes the 1280 viewer copy in the
 * background, so a photo is ready to open full screen by the time anyone
 * taps it (`npm run photos:sizes` made them for photos stored before).
 */
export const PHOTO_SIZES = ['400', '1024', '1280', '1600'] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];
export const SIZES_FOLDER = 'sizes';
/** The full-screen viewer's copy, made ahead of time with every tile. */
export const VIEWER_SIZE: PhotoSize = '1280';

interface SizeSpec {
  /** 'short': the short side is `px` (fills a square tile); 'long': the long side is `px` (fits a screen). */
  side: 'short' | 'long';
  type: 'image/jpeg' | 'image/webp';
}
/**
 * How each copy is made. The viewer copy is WebP with its long side 1280:
 * about a third of the old 1600 JPEG (which was 1600 on the *short* side,
 * 2133 px tall, 200-850 KB) for the same look on a phone screen.
 */
export const SIZE_SPECS: Record<PhotoSize, SizeSpec> = {
  '400': { side: 'short', type: 'image/jpeg' },
  '1024': { side: 'short', type: 'image/jpeg' },
  '1280': { side: 'long', type: 'image/webp' },
  '1600': { side: 'short', type: 'image/jpeg' },
};

/** At most this many photos are shrunk at once per server copy (each takes memory). */
const MAX_AT_ONCE = 3;

type Shrink = (original: Buffer, size: PhotoSize) => Promise<Buffer>;

/** Default shrink, per `SIZE_SPECS`: turned upright, never enlarged. */
export const shrinkWithSharp: Shrink = async (original, size) => {
  const { default: sharp } = await import('sharp');
  const px = Number(size);
  const spec = SIZE_SPECS[size];
  const img = sharp(original, { failOn: 'none' })
    .rotate()
    .resize({ width: px, height: px, fit: spec.side === 'short' ? 'outside' : 'inside', withoutEnlargement: true });
  return spec.type === 'image/webp' ? img.webp({ quality: 70, effort: 4 }).toBuffer() : img.jpeg({ quality: 72, mozjpeg: true }).toBuffer();
};

function storage() {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
  if (!base || !key) throw new ServiceUnavailableException('Photo storage is not set up on the server yet');
  return {
    /** Read: the authenticated download address. Write: the upload address. */
    read: (path: string) => `${base}/storage/v1/object/authenticated/${bucket}/${encodeURI(path)}`,
    write: (path: string) => `${base}/storage/v1/object/${bucket}/${encodeURI(path)}`,
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  };
}

@Injectable()
export class PhotoSizesService {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  /** How a photo is shrunk (tests swap it). */
  shrink: Shrink = shrinkWithSharp;

  /**
   * The photo at `path` shrunk to `width`, or null when it can't be shrunk
   * (e.g. a HEIC file sharp can't read): the caller then sends the original.
   * Throws NotFound when the photo isn't in storage.
   */
  async sized(path: string, width: PhotoSize): Promise<Buffer | null> {
    const s = storage();
    const copy = `${SIZES_FOLDER}/${width}/${path}`;
    const kept = await this.read(s, copy);
    if (kept) return kept;
    const original = await this.read(s, path);
    if (!original) throw new NotFoundException('Photo not found');
    let small: Buffer;
    try {
      small = await this.limited(() => this.shrink(original, width));
    } catch {
      return null;
    }
    runLater(() => this.write(s, copy, small, width));
    // A tile is shown before anyone can tap it: make the viewer's copy now, while the original is in memory.
    if (width === '400') runLater(() => this.make(s, path, original, VIEWER_SIZE));
    return small;
  }

  /** Make and keep one copy from an original already read (used ahead of time; skips one already kept). */
  private async make(s: ReturnType<typeof storage>, path: string, original: Buffer, width: PhotoSize): Promise<void> {
    const copy = `${SIZES_FOLDER}/${width}/${path}`;
    if (await this.exists(s, copy)) return;
    const small = await this.limited(() => this.shrink(original, width));
    await this.write(s, copy, small, width);
  }

  private async exists(s: ReturnType<typeof storage>, path: string): Promise<boolean> {
    const res = await fetch(s.read(path), { method: 'HEAD', headers: s.headers });
    return res.ok;
  }

  private async read(s: ReturnType<typeof storage>, path: string): Promise<Buffer | null> {
    let res: Response;
    try {
      res = await fetch(s.read(path), { headers: s.headers });
    } catch {
      return null;
    }
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }

  private async write(s: ReturnType<typeof storage>, path: string, body: Buffer, width: PhotoSize): Promise<void> {
    const res = await fetch(s.write(path), {
      method: 'POST',
      headers: { ...s.headers, 'Content-Type': SIZE_SPECS[width].type, 'x-upsert': 'true', 'Cache-Control': 'max-age=31536000' },
      body: new Uint8Array(body),
    });
    if (!res.ok) throw new Error(`Saving a small photo failed (${res.status})`);
  }

  private async limited<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= MAX_AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    this.running += 1;
    try {
      return await work();
    } finally {
      this.running -= 1;
      this.waiting.shift()?.();
    }
  }
}
