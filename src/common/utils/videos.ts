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

/**
 * Voice notes (Gagan, Dec 2026: workers who can't type speak a note of up
 * to 30 s on Add work, Add harvest and Photo update). They ride on the
 * entry's `photos` like videos and live in the same `videos/` folder, so
 * they share the monthly video space and everything that skips videos
 * (sharp, Claude, the public API, the weekly backup) skips them too. Phones
 * record AAC in an .m4a (iPhone, Android, Safari) or Opus in WebM (Chrome);
 * WebM audio is stored as `.weba` so it is never taken for a WebM video.
 */
export const VOICE_TYPES = {
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'weba',
  'audio/ogg': 'ogg',
} as const;
export type VoiceContentType = keyof typeof VOICE_TYPES;

/** Recordings: videos and voice notes, stored in the videos folder under one monthly cap. */
export const RECORDING_TYPES = { ...VIDEO_TYPES, ...VOICE_TYPES } as const;
export type RecordingContentType = keyof typeof RECORDING_TYPES;

/** File extensions of voice notes. */
export const VOICE_EXTENSIONS = ['m4a', 'aac', 'weba', 'ogg'] as const;

/** The folder inside a farm's folder that holds its videos. */
export const VIDEO_FOLDER = 'videos';

/** Default space a farm's videos may take each calendar month (MB); `VIDEO_MONTHLY_MB` overrides, 0 turns videos off. */
export const DEFAULT_VIDEO_MONTHLY_MB = 150;

export function isVideoType(contentType: string): contentType is VideoContentType {
  return Object.prototype.hasOwnProperty.call(VIDEO_TYPES, contentType);
}

export function isVoiceType(contentType: string): contentType is VoiceContentType {
  return Object.prototype.hasOwnProperty.call(VOICE_TYPES, contentType);
}

/** A video or a voice note: stored in the videos folder, counted against `VIDEO_MONTHLY_MB`. */
export function isRecordingType(contentType: string): contentType is RecordingContentType {
  return isVideoType(contentType) || isVoiceType(contentType);
}

/** True for a stored recording's path or address (its folder, or a video or voice file extension). Never an image. */
export function isVideoPath(pathOrUrl: string): boolean {
  return pathOrUrl.includes(`/${VIDEO_FOLDER}/`) || /\.(mp4|mov|m4v|webm|3gp|m4a|aac|weba|ogg)$/i.test(pathOrUrl);
}

/** Prisma filter for photo rows that aren't voice notes (the photo feed shows pictures and videos only). */
export const NOT_VOICE = { NOT: { OR: VOICE_EXTENSIONS.map((ext) => ({ url: { endsWith: `.${ext}` } })) } };

/** Prisma filter for photo rows that are pictures, not videos (reports and the public API read only those). */
export const NOT_VIDEO = { NOT: { url: { contains: `/${VIDEO_FOLDER}/` } } } as const;

/** This month's video and voice-note space for each farm, in bytes. */
export function videoMonthlyBytes(): number {
  const raw = process.env.VIDEO_MONTHLY_MB;
  const mb = raw === undefined || raw.trim() === '' || Number.isNaN(Number(raw)) ? DEFAULT_VIDEO_MONTHLY_MB : Math.max(0, Number(raw));
  return Math.round(mb * 1024 * 1024);
}
