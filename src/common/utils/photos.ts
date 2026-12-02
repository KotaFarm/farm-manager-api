import { BadRequestException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';

interface PhotoIn {
  url: string;
  source?: PhotoSource;
  caption?: string;
}

/** Where this farm's photos live: `<storage>/object/public/<bucket>/<farmId>/`. */
export function farmPhotoPrefix(farmId: string): string | null {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  if (!base) return null;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
  return `${base}/storage/v1/object/public/${bucket}/${farmId}/`;
}

/**
 * Photos sent with an entry must be files uploaded to our own storage for
 * this farm (via `POST /uploads/photo`), never a link to some other site.
 * Returns them marked as stored with us.
 */
export function ownFarmPhotos(farmId: string, photos: PhotoIn[] | undefined) {
  if (!photos?.length) return [];
  const prefix = farmPhotoPrefix(farmId);
  const ok = (url: string) => !!prefix && url.startsWith(prefix) && !url.includes('..') && !url.includes('?') && !url.includes('#');
  if (!photos.every((p) => ok(p.url))) {
    throw new BadRequestException('Photos must be uploaded through the app');
  }
  return photos.map((p) => ({ ...p, source: PhotoSource.SUPABASE }));
}
