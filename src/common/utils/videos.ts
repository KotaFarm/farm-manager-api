/**
 * Short videos ride on every entry's `photos` (Gagan, Dec 2026: "wherever
 * there is a photo option… allow video selection"). They are stored in the
 * same private bucket under `<farmId>/videos/<YYYY-MM>/<uuid>.<ext>` and
 * saved in the same photo tables: the folder (and the extension) is what
 * marks a "photo" as a video. Nothing that shrinks or reads images
 * (sharp, Claude's farm reports, the public website) ever gets one.
 */
export const VIDEO_TYPES = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
} as const;
export type VideoContentType = keyof typeof VIDEO_TYPES;

/** The folder inside a farm's folder that holds its videos. */
export const VIDEO_FOLDER = 'videos';

/** Default space a farm's videos may take each calendar month (MB); `VIDEO_MONTHLY_MB` overrides, 0 turns videos off. */
export const DEFAULT_VIDEO_MONTHLY_MB = 150;

export function isVideoType(contentType: string): contentType is VideoContentType {
  return Object.prototype.hasOwnProperty.call(VIDEO_TYPES, contentType);
}

/** True for a stored video's path or address (its folder, or a video file extension). */
export function isVideoPath(pathOrUrl: string): boolean {
  return pathOrUrl.includes(`/${VIDEO_FOLDER}/`) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(pathOrUrl);
}

/** Prisma filter for photo rows that are pictures, not videos (reports and the public API read only those). */
export const NOT_VIDEO = { NOT: { url: { contains: `/${VIDEO_FOLDER}/` } } } as const;

/** This month's video space for each farm, in bytes. */
export function videoMonthlyBytes(): number {
  const raw = process.env.VIDEO_MONTHLY_MB;
  const mb = raw === undefined || raw.trim() === '' || Number.isNaN(Number(raw)) ? DEFAULT_VIDEO_MONTHLY_MB : Math.max(0, Number(raw));
  return Math.round(mb * 1024 * 1024);
}
