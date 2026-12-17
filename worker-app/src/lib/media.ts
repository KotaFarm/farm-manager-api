/**
 * Short videos ride along with photos everywhere (Gagan, Dec 2026): a
 * `PendingPhoto` with a `video/…` type on the phone, and an address under
 * `<farm>/videos/` (or with a video file extension) once sent.
 */

/** A video, not a photo, by its type. */
export function isVideo(photo: { mimeType: string }): boolean {
  return photo.mimeType.startsWith('video/');
}

/** A video, by its address: the server's `videos/` folder, or a video file extension (`….mp4`, `idb:….mov`). */
export function isVideoUri(uri: string): boolean {
  // Voice notes are kept in the same folder.
  if (isAudioUri(uri)) return false;
  return /(^|\/|%2F)videos(\/|%2F)/i.test(uri) || /\.(mp4|mov|m4v|webm|3gp)($|[?&#])/i.test(uri);
}

/**
 * Voice notes (Gagan, Dec 2026: workers who can't type speak a note of up to
 * 30 s). Like videos they ride on an entry's photos: a `PendingPhoto` with
 * an `audio/…` type on the phone, a `….m4a` / `….weba` (Chrome's WebM
 * audio) / `….aac` / `….ogg` address once sent, stored in the server's
 * `videos/` folder.
 */
export function isAudio(photo: { mimeType: string }): boolean {
  return photo.mimeType.startsWith('audio/');
}

/** A voice note, by its address (the extension, before any query string). */
export function isAudioUri(uri: string): boolean {
  return /\.(m4a|aac|weba|ogg)($|[?&#])/i.test(uri);
}

/** The API's type and file extension for a recorded voice note's type ("audio/webm;codecs=opus" → audio/webm, weba). */
export function voiceType(mimeType: string | undefined | null): { type: string; ext: string } {
  const type = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (type === 'audio/webm') return { type, ext: 'weba' };
  if (type === 'audio/ogg') return { type, ext: 'ogg' };
  if (type === 'audio/aac') return { type, ext: 'aac' };
  // iPhones, Android and Safari record AAC in an MPEG-4 file.
  return { type: 'audio/mp4', ext: 'm4a' };
}

/** A PDF (an expense invoice, Gagan, Dec 2026), by its type. */
export function isPdf(photo: { mimeType: string }): boolean {
  return photo.mimeType === 'application/pdf';
}

/** A PDF, by its address (`….pdf`, before any query string; a signed link names it in `p=`). */
export function isPdfUri(uri: string): boolean {
  return /\.pdf($|[?&#])/i.test(uri);
}
