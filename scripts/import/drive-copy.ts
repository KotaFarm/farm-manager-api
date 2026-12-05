/**
 * Pure helpers for `npm run photos:to-drive` (scripts/copy-photos-to-drive.ts):
 * where in the AppSheet Drive folder a photo taken in the app goes, and its name.
 */

export type DriveFolder = 'Daily Work_Images' | 'Harvest_Images' | 'Progress_Images' | 'Plantings_Images';

export interface AppPhoto {
  url: string;
  folder: DriveFolder;
  /** When it was taken, else when it was saved. */
  at: Date;
}

/** The bucket path of one of our photos, or null for AppSheet imports and anything not ours. */
export function appPhotoPath(url: string, bucket: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  const path = decodeURI(url.slice(i + marker.length));
  return path.includes('/appsheet/') ? null : path;
}

/** "Kovana app 2026-12-04 544263d7.jpg": the India date, then the start of the file's id. */
export function driveName(path: string, at: Date): string {
  const day = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  const stem = (dot > 0 ? file.slice(0, dot) : file).replace(/[^\w-]/g, '').slice(0, 8);
  const ext = dot > 0 ? file.slice(dot + 1).toLowerCase() : 'jpg';
  return `Kovana app ${day} ${stem}.${ext}`;
}
