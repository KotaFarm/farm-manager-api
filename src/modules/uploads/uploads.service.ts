import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export const PHOTO_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
} as const;
export type PhotoContentType = keyof typeof PHOTO_TYPES;

/** How long the storage link behind a /v1/photos redirect works. */
export const VIEW_SECONDS = 600;

/**
 * Photo uploads go straight from the phone to Supabase Storage. The API
 * only hands out a one-time signed upload URL, so the service-role key
 * never leaves the server and large files never pass through the API.
 */
@Injectable()
export class UploadsService {
  async createPhotoUpload(farmId: string, contentType: PhotoContentType) {
    const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
    if (!base || !key) {
      throw new ServiceUnavailableException('Photo upload is not set up on the server yet');
    }

    const month = new Date().toISOString().slice(0, 7);
    const path = `${farmId}/activities/${month}/${randomUUID()}.${PHOTO_TYPES[contentType]}`;

    let res: Response;
    try {
      res = await fetch(`${base}/storage/v1/object/upload/sign/${bucket}/${path}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: '{}',
      });
    } catch {
      throw new BadGatewayException('Could not reach photo storage');
    }
    if (!res.ok) throw new BadGatewayException('Photo storage refused the upload');
    const data = (await res.json()) as { url?: string };
    if (!data.url) throw new BadGatewayException('Photo storage gave no upload URL');

    return {
      /** PUT the image bytes here, with the headers below. Valid for a short time. */
      uploadUrl: `${base}/storage/v1${data.url}`,
      method: 'PUT' as const,
      headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
      /** Save this URL on the activity's photos once the upload succeeds. */
      publicUrl: `${base}/storage/v1/object/public/${bucket}/${path}`,
      path,
    };
  }

  /**
   * A 10-minute link to view one photo in the private bucket (the target of
   * the signed /v1/photos links). The caller has already checked the
   * link's signature, so `path` is one the API handed out.
   */
  async viewUrl(path: string): Promise<string> {
    const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
    if (!base || !key) throw new ServiceUnavailableException('Photo storage is not set up on the server yet');
    let res: Response;
    try {
      res = await fetch(`${base}/storage/v1/object/sign/${bucket}/${encodeURI(path)}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: VIEW_SECONDS }),
      });
    } catch {
      throw new BadGatewayException('Could not reach photo storage');
    }
    if (res.status === 400 || res.status === 404) throw new NotFoundException('Photo not found');
    if (!res.ok) throw new BadGatewayException('Photo storage refused the link');
    const data = (await res.json()) as { signedURL?: string };
    if (!data.signedURL) throw new BadGatewayException('Photo storage gave no link');
    return `${base}/storage/v1${data.signedURL}`;
  }
}
