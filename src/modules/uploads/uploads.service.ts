import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { coded } from '../../common/http/api-error';
import { RECORDING_TYPES, VIDEO_FOLDER, isRecordingType, videoMonthlyBytes } from '../../common/utils/videos';

export const PHOTO_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
} as const;
export type PhotoContentType = keyof typeof PHOTO_TYPES;

/** What an entry's "photos" may be: a photo, a short video or a voice note (src/common/utils/videos.ts). */
export const MEDIA_TYPES = { ...PHOTO_TYPES, ...RECORDING_TYPES } as const;
export type MediaContentType = keyof typeof MEDIA_TYPES;

export const VIDEO_LIMIT_MESSAGE = "This month's space for videos and voice notes is used up. Send photos instead; they work again next month.";

/** Farm documents: a PDF, or a photo / scan of the paper. */
export const DOCUMENT_TYPES = { 'application/pdf': 'pdf', ...PHOTO_TYPES } as const;
export type DocumentContentType = keyof typeof DOCUMENT_TYPES;

/** An expense's bill: a PDF invoice or a photo of the paper (Gagan, Dec 2026). */
export const EXPENSE_FILE_TYPES = DOCUMENT_TYPES;
export type ExpenseFileContentType = DocumentContentType;

/** A PDF, by its address (an expense invoice or a farm document): never shrunk or shown as an image. */
export function isPdfPath(pathOrUrl: string): boolean {
  return /\.pdf$/i.test(pathOrUrl);
}

/** Files per storage list call. */
const LIST_PAGE = 1000;

function storageConfig() {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
  if (!base || !key) throw new ServiceUnavailableException('Photo upload is not set up on the server yet');
  return { base, key, bucket };
}

/** How long the storage link behind a /v1/photos redirect works. */
export const VIEW_SECONDS = 600;

/**
 * Photo uploads go straight from the phone to Supabase Storage. The API
 * only hands out a one-time signed upload URL, so the service-role key
 * never leaves the server and large files never pass through the API.
 */
@Injectable()
export class UploadsService {
  /**
   * A photo goes under `<farmId>/activities/<month>/`; a video or voice note
   * under `<farmId>/videos/<month>/`, only while the farm's recordings this month take
   * less than `VIDEO_MONTHLY_MB` (403 `VIDEO_LIMIT` otherwise: the free
   * plan's storage is small). The bucket refuses any file over 15 MB.
   */
  async createPhotoUpload(farmId: string, contentType: MediaContentType) {
    const month = new Date().toISOString().slice(0, 7);
    if (isRecordingType(contentType)) {
      const folder = `${farmId}/${VIDEO_FOLDER}/${month}`;
      if ((await this.folderBytes(folder)) >= videoMonthlyBytes()) throw coded(ForbiddenException, 'VIDEO_LIMIT', VIDEO_LIMIT_MESSAGE);
      return this.signUpload(`${folder}/${randomUUID()}.${RECORDING_TYPES[contentType]}`, contentType);
    }
    return this.signUpload(`${farmId}/activities/${month}/${randomUUID()}.${PHOTO_TYPES[contentType]}`, contentType);
  }

  /** Bytes stored directly in one folder (Supabase's list answers each file's size). */
  async folderBytes(prefix: string): Promise<number> {
    const { base, key, bucket } = storageConfig();
    let total = 0;
    let offset = 0;
    let full = true;
    while (full) {
      let res: Response;
      try {
        res = await fetch(`${base}/storage/v1/object/list/${bucket}`, {
          method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefix, limit: LIST_PAGE, offset }),
        });
      } catch {
        throw new BadGatewayException('Could not reach photo storage');
      }
      if (!res.ok) throw new BadGatewayException('Photo storage refused the list');
      const page = (await res.json()) as { metadata?: { size?: number } | null }[];
      for (const item of page) total += Number(item.metadata?.size ?? 0);
      full = page.length === LIST_PAGE;
      offset += LIST_PAGE;
    }
    return total;
  }

  /** The same for a farm document (Owners): kept under `<farmId>/documents/`. */
  createDocumentUpload(farmId: string, contentType: DocumentContentType) {
    return this.signUpload(`${farmId}/documents/${randomUUID()}.${DOCUMENT_TYPES[contentType]}`, contentType);
  }

  /**
   * The same for an expense's bill (Owners and Managers): a PDF invoice or
   * a photo, under `<farmId>/expenses/<month>/`, which never goes to the
   * farm's Drive photo folders.
   */
  createExpenseUpload(farmId: string, contentType: ExpenseFileContentType) {
    const month = new Date().toISOString().slice(0, 7);
    return this.signUpload(`${farmId}/expenses/${month}/${randomUUID()}.${EXPENSE_FILE_TYPES[contentType]}`, contentType);
  }

  private async signUpload(path: string, contentType: string) {
    const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
    if (!base || !key) {
      throw new ServiceUnavailableException('Photo upload is not set up on the server yet');
    }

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
      /** PUT the file's bytes here, with the headers below. Valid for a short time. */
      uploadUrl: `${base}/storage/v1${data.url}`,
      method: 'PUT' as const,
      headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
      /** Save this URL on the record once the upload succeeds. */
      publicUrl: `${base}/storage/v1/object/public/${bucket}/${path}`,
      path,
    };
  }

  /**
   * Store a file the API made itself (a harvest report card) at `path` in
   * the private bucket and answer its canonical address, which answers
   * sign on the way out like any photo.
   */
  async saveFile(path: string, body: Buffer, contentType: string): Promise<string> {
    const { base, key, bucket } = storageConfig();
    let res: Response;
    try {
      res = await fetch(`${base}/storage/v1/object/${bucket}/${path}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': contentType, 'Cache-Control': 'max-age=31536000' },
        body: new Uint8Array(body),
      });
    } catch {
      throw new BadGatewayException('Could not reach photo storage');
    }
    if (!res.ok) throw new BadGatewayException('Photo storage refused the file');
    return `${base}/storage/v1/object/public/${bucket}/${path}`;
  }

  /**
   * Delete one stored file (a removed farm document). Best effort: a file
   * left behind is private and harmless, so failures are only reported.
   */
  async removeFile(path: string): Promise<boolean> {
    const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
    if (!base || !key) return false;
    try {
      const res = await fetch(`${base}/storage/v1/object/${bucket}`, {
        method: 'DELETE',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] }),
      });
      return res.ok;
    } catch {
      return false;
    }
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
