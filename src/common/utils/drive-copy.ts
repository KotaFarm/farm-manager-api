import { createHmac } from 'node:crypto';

/**
 * Photos in Google Drive (Gagan, Dec 2026): every farm photo also goes into
 * the AppSheet Drive folders, next to the AppSheet photos, through a small
 * Apps Script web app that runs as the farm's Google account
 * (scripts/drive-copy/Code.gs). Phones send the full-size original there
 * (`POST /v1/uploads/drive-original` gives them a one-file ticket), and the
 * nightly "Backup" job copies the app-size photo of any that didn't make it
 * (scripts/copy-photos-to-drive.ts). Both use these names, so a photo is
 * never there twice.
 */

export type DriveFolder = 'Daily Work_Images' | 'Harvest_Images' | 'Progress_Images' | 'Plantings_Images';

/** How long a phone's ticket to send one original to Drive works. */
export const DRIVE_TICKET_SECONDS = 30 * 60;

/** The Apps Script address and its shared secret, or null when Drive copies aren't set up. */
export function driveCopyConfig(): { url: string; secret: string } | null {
  const url = process.env.DRIVE_COPY_URL?.trim();
  const secret = process.env.DRIVE_COPY_SECRET?.trim();
  return url && secret ? { url, secret } : null;
}

/**
 * Farms (slugs) whose photos go to the Drive folder: `DRIVE_COPY_FARMS`,
 * comma-separated, default `kovana`. The folder is one farm's own Google
 * Drive, so no other farm (the reviewers' demo farm, a new farm) may ever
 * add files to it.
 */
export function driveCopyFarms(env: NodeJS.ProcessEnv = process.env): string[] {
  const listed = env.DRIVE_COPY_FARMS?.split(',').map((s) => s.trim()).filter(Boolean);
  return listed?.length ? listed : ['kovana'];
}

/** The bucket path of one of our photos, or null for AppSheet imports and anything not ours. */
export function appPhotoPath(url: string, bucket: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  const path = decodeURI(url.slice(i + marker.length));
  return path.includes('/appsheet/') ? null : path;
}

/** "Kovana app 2026-12-04 544263d7": the India date, then the start of the file's id (no extension). */
export function driveStem(path: string, at: Date): string {
  const day = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  const id = (dot > 0 ? file.slice(0, dot) : file).replace(/[^\w-]/g, '').slice(0, 8);
  return `Kovana app ${day} ${id}`;
}

/** The stem plus an extension (lower case; jpg when none). */
export function driveName(stem: string, ext: string | undefined): string {
  return `${stem}.${(ext || 'jpg').toLowerCase()}`;
}

/** The name without its extension, to match an original with its app-size copy. */
export const stemOf = (name: string) => name.replace(/\.[^.]+$/, '');

/** The ticket's signature: HMAC-SHA256 of folder, name and expiry, hex (Code.gs checks it). */
export function driveTicketSignature(secret: string, folder: string, name: string, expires: number): string {
  return createHmac('sha256', secret).update(`${folder}\n${name}\n${expires}`).digest('hex');
}
