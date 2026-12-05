/**
 * Pure planning for `npm run photos:shrink-appsheet` (scripts/shrink-appsheet-photos.ts):
 * which AppSheet originals in our bucket can be replaced by an app-size copy.
 */

/** A file in the bucket, as Supabase's list answer gives it. */
export interface StoredFile {
  path: string;
  size: number;
  /** Supabase's eTag: the MD5 of the bytes, in quotes. */
  eTag: string;
}

/** Same as the app's shrink (worker-app/src/lib/device.ts: PHOTO_MAX_SIDE, PHOTO_QUALITY). */
export const SHRINK_MAX_SIDE = 1600;
export const SHRINK_QUALITY = 72;
/** Files at or under this are already about app size: left as they are. */
export const SHRINK_MIN_BYTES = 700_000;

export type ShrinkPlan = {
  /** To replace: the bucket file and the Drive file with the same bytes. */
  todo: { file: StoredFile; driveId: string }[];
  alreadySmall: number;
  /** Not JPEG (PNG, HEIC…): left as they are. */
  notJpeg: number;
  /** No Drive file has the same bytes: left as they are, reported. */
  notInDrive: StoredFile[];
};

export const md5Of = (eTag: string) => eTag.replace(/"/g, '').toLowerCase();

/**
 * Only AppSheet originals (`<farm>/…/appsheet/…`, never `sizes/`) bigger
 * than app size, and only when Google Drive holds a file with exactly the
 * same bytes (same MD5), so the full-size photo is never lost.
 */
export function planShrink(files: StoredFile[], drive: { id: string; md5Checksum?: string }[]): ShrinkPlan {
  const byMd5 = new Map(drive.filter((d) => d.md5Checksum).map((d) => [d.md5Checksum!.toLowerCase(), d.id]));
  const plan: ShrinkPlan = { todo: [], alreadySmall: 0, notJpeg: 0, notInDrive: [] };
  for (const file of files) {
    if (file.path.startsWith('sizes/') || !file.path.includes('/appsheet/')) continue;
    if (file.size <= SHRINK_MIN_BYTES) plan.alreadySmall++;
    else if (!/\.jpe?g$/i.test(file.path)) plan.notJpeg++;
    else {
      const driveId = byMd5.get(md5Of(file.eTag));
      if (driveId) plan.todo.push({ file, driveId });
      else plan.notInDrive.push(file);
    }
  }
  return plan;
}
