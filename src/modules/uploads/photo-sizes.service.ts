import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { runLater } from '../notifications/background';

/**
 * Smaller copies of farm photos, so a screen of tiles doesn't download
 * full camera photos (imported AppSheet photos average ~3 MB each).
 *
 * `GET /v1/photos?…&w=400` asks for one (400 tiles, 1600 full screen,
 * 1024 for the farm health report's AI look, see `farm-health`). The first time, the API reads the
 * original from the private bucket, shrinks it with sharp and keeps the
 * copy in the same bucket under `sizes/<w>/<path>` (outside every farm's
 * folder, so no photo link can ever name it directly). Later asks read that
 * copy. The answer is the image itself, not a redirect, so its address stays
 * the same all day and phones keep it in their image cache.
 */
export const PHOTO_SIZES = ['400', '1024', '1600'] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];
export const SIZES_FOLDER = 'sizes';

/** At most this many photos are shrunk at once per server copy (each takes memory). */
const MAX_AT_ONCE = 3;

type Shrink = (original: Buffer, width: number) => Promise<Buffer>;

/** Default shrink: longest needed side `width`, turned upright, JPEG. Never enlarges. */
export const shrinkWithSharp: Shrink = async (original, width) => {
  const { default: sharp } = await import('sharp');
  return sharp(original, { failOn: 'none' })
    .rotate()
    .resize({ width, height: width, fit: 'outside', withoutEnlargement: true })
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer();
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
      small = await this.limited(() => this.shrink(original, Number(width)));
    } catch {
      return null;
    }
    runLater(() => this.write(s, copy, small));
    return small;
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

  private async write(s: ReturnType<typeof storage>, path: string, body: Buffer): Promise<void> {
    const res = await fetch(s.write(path), {
      method: 'POST',
      headers: { ...s.headers, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'Cache-Control': 'max-age=31536000' },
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
