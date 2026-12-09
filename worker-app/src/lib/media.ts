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
  return /(^|\/|%2F)videos(\/|%2F)/i.test(uri) || /\.(mp4|mov|m4v|webm|3gp)($|[?&#])/i.test(uri);
}
