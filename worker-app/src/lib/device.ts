import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { fileBytes, forgetPhoto, keepPhoto, readPhoto } from './photoFiles';
import { exifMeta, localIso, type PhotoMeta } from './photoMeta';
import type { PendingPhoto } from './outbox';
import { voiceType } from './media';

/** Phone features: ids, camera, location. Thin wrappers so screens stay simple. */

export function newClientId(): string {
  return randomUUID();
}

/** Photos are shrunk to this many pixels on the long side (about 200–400 KB). */
export const PHOTO_MAX_SIDE = 1600;
/** JPEG quality for shrunk photos. */
export const PHOTO_QUALITY = 0.7;

/**
 * Camera if allowed, else the photo library. null if the worker cancels.
 * The photo is shrunk (fast to send on weak signal; re-saving drops the
 * details hidden in the file) and kept somewhere the phone won't clear
 * until it has been sent. When and where it was taken are read first
 * (`meta`) and sent with it, so photos of one plant line up over time.
 */
export async function pickPhoto(): Promise<PendingPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: true };
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  const result = granted
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  return keepPicked(result.assets[0], granted);
}

/**
 * When and where a photo was taken: its EXIF data; for a camera photo
 * without it, now and the phone's location; for a web pick without it, the
 * file's date. Missing parts stay unknown.
 */
export async function photoMeta(asset: ImagePicker.ImagePickerAsset, camera: boolean): Promise<PhotoMeta> {
  const meta = exifMeta(asset.exif);
  if (!meta.takenAt && camera) meta.takenAt = localIso(new Date());
  const modified = asset.file?.lastModified;
  if (!meta.takenAt && modified) meta.takenAt = localIso(new Date(modified));
  if (camera && meta.latitude === undefined) {
    const here = await currentLocation();
    if (here) Object.assign(meta, here);
  }
  return meta;
}

/** Most photos (and videos) picked from the gallery at once. */
export const GALLERY_MAX = 10;

/**
 * Photos already on the phone (its gallery / photo library), several at
 * once, each shrunk and kept like a camera photo. [] when cancelled.
 * Photos only (farm documents use it); forms use `pickMedia`.
 */
export async function pickFromGallery(): Promise<PendingPhoto[]> {
  return (await pickFromLibrary(false)).picked;
}

/**
 * Photos and videos already on the phone, several at once (every photo
 * button: Gagan, Dec 2026). Videos longer than `VIDEO_MAX_SECONDS` or
 * bigger than `VIDEO_MAX_BYTES` are left out and counted in `skipped`.
 */
export function pickMedia(): Promise<Picked> {
  return pickFromLibrary(true);
}

/** What a picker gave: what was kept, and how many videos were too long or too big. */
export interface Picked {
  picked: PendingPhoto[];
  skipped: number;
}

async function pickFromLibrary(videos: boolean): Promise<Picked> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: videos ? ['images', 'videos'] : ['images'],
    quality: 1,
    exif: true,
    allowsMultipleSelection: true,
    selectionLimit: GALLERY_MAX,
    orderedSelection: true,
    ...(videos ? { videoExportPreset: GALLERY_VIDEO_PRESET } : {}),
  });
  const out: Picked = { picked: [], skipped: 0 };
  if (result.canceled) return out;
  // One at a time: shrinking several big photos at once can run a cheap phone out of memory.
  for (const asset of result.assets.slice(0, GALLERY_MAX)) {
    const kept = asset.type === 'video' ? await keepVideo(asset, false) : await keepPicked(asset, false);
    if (kept) out.picked.push(kept);
    else out.skipped += 1;
  }
  return out;
}

/**
 * Videos are short on purpose: the farm's storage is Supabase's free plan
 * (1 GB in all; the API also caps each farm's videos a month,
 * `VIDEO_MONTHLY_MB`). The camera stops at this length; longer videos from
 * the gallery are refused.
 */
export const VIDEO_MAX_SECONDS = 30;
/** Biggest video kept (the storage bucket refuses anything over 15 MB). */
export const VIDEO_MAX_BYTES = 15 * 1024 * 1024;
/** iPhone camera videos at 640×480 (`UIImagePickerControllerQualityType.VGA640x480`): about 5 MB for 30 s. */
export const CAMERA_VIDEO_QUALITY = 3;
/** iPhone gallery videos are re-made at 640×480 H.264 (`VideoExportPreset.H264_640x480`). Android has no such option. */
export const GALLERY_VIDEO_PRESET = 4;

/** The video types the API takes, by file extension. */
const VIDEO_EXT: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp' };
const VIDEO_TYPE_EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp' };

/** The API's type for a picked video, or null for a kind it doesn't take. */
export function videoType(asset: Pick<ImagePicker.ImagePickerAsset, 'mimeType' | 'fileName' | 'uri'>): string | null {
  if (asset.mimeType && VIDEO_TYPE_EXT[asset.mimeType]) return asset.mimeType;
  const ext = /\.(\w+)$/.exec(asset.fileName ?? asset.uri)?.[1]?.toLowerCase();
  return (ext && VIDEO_EXT[ext]) || null;
}

/**
 * Record a short video with the camera (`VIDEO_MAX_SECONDS`). Nothing
 * picked when cancelled or the camera isn't allowed; skipped when it came
 * out too big (Android records at full quality: about 10 s fits).
 */
export async function recordVideo(): Promise<Picked> {
  const out: Picked = { picked: [], skipped: 0 };
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) return out;
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: VIDEO_MAX_SECONDS, videoQuality: CAMERA_VIDEO_QUALITY });
  if (result.canceled) return out;
  const kept = await keepVideo(result.assets[0], true);
  if (kept) out.picked.push(kept);
  else out.skipped = 1;
  return out;
}

/**
 * Keep a video as it is (phones can't shrink one without a new app build)
 * if it is short and small enough; null otherwise. The same file is its
 * "original", so it also goes to the farm's Google Drive once saved.
 */
async function keepVideo(asset: ImagePicker.ImagePickerAsset, camera: boolean): Promise<PendingPhoto | null> {
  const type = videoType(asset);
  // A second over: phones round lengths.
  if (!type || (asset.duration ?? 0) > (VIDEO_MAX_SECONDS + 1) * 1000 || (asset.fileSize ?? 0) > VIDEO_MAX_BYTES) return null;
  const meta = await photoMeta(asset, camera);
  const uri = await keepPhoto(asset.uri, newClientId(), VIDEO_TYPE_EXT[type]);
  if ((await fileBytes(uri)) > VIDEO_MAX_BYTES) {
    await forgetPhoto(uri);
    return null;
  }
  return { uri, mimeType: type, ...meta, original: uri, originalType: type };
}

async function keepPicked(asset: ImagePicker.ImagePickerAsset, camera: boolean): Promise<PendingPhoto> {
  const meta = await photoMeta(asset, camera);
  const small = await shrinkPhoto(asset.uri, asset.width, asset.height);
  const id = newClientId();
  const uri = await keepPhoto(small ? small : asset.uri, id);
  if (!small) return { uri, mimeType: asset.mimeType ?? 'image/jpeg', ...meta };
  // The full-size original is kept too: it goes to the farm's Google Drive once saved (lib/driveOriginals.ts).
  const original = await keepPhoto(asset.uri, `${id}-full`);
  return { uri, mimeType: 'image/jpeg', ...meta, original, originalType: asset.mimeType ?? 'image/jpeg' };
}

/** A smaller JPEG copy of the photo, or null if it couldn't be made (then the original is sent). */
export async function shrinkPhoto(uri: string, width: number, height: number): Promise<string | null> {
  try {
    const step = ImageManipulator.manipulate(uri);
    const long = Math.max(width, height);
    if (long > PHOTO_MAX_SIDE) step.resize(width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE });
    const image = await step.renderAsync();
    const saved = await image.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG });
    return saved.uri;
  } catch {
    return null;
  }
}

/** Photos sent to Claude to be read are this wide: enough for scale digits, few tokens. */
export const READ_WIDTH = 1024;

/** A 1024 px JPEG of a photo as base64, for Claude to read; null if it couldn't be made. */
export async function photoForReading(uri: string): Promise<string | null> {
  // On the web a kept photo is `idb:<name>` (photoFiles.web.ts), which a
  // browser can't load as an image: hand the manipulator a blob: link to its bytes.
  let link: string | null = null;
  try {
    if (uri.startsWith(KEPT_ON_WEB)) link = URL.createObjectURL(await readPhoto(uri));
    const image = await ImageManipulator.manipulate(link ?? uri).resize({ width: READ_WIDTH }).renderAsync();
    const saved = await image.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG, base64: true });
    return saved.base64 ?? null;
  } catch {
    return null;
  } finally {
    if (link) URL.revokeObjectURL(link);
  }
}

/** How photoFiles.web.ts addresses a photo kept in the browser. */
const KEPT_ON_WEB = 'idb:';

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** A fix this recent is good enough for "where was this work done". */
export const LAST_KNOWN_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Where the phone is, if the worker allows it — never holds up saving.
 * Uses the phone's recent fix straight away when it has one; otherwise asks
 * for a new fix and gives up after `timeoutMs`, returning null.
 */
export async function currentLocation(
  timeoutMs = 1500,
): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return null;
    const recent = await Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }).catch(() => null);
    const position =
      recent ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]));
    if (!position) return null;
    return { latitude: round6(position.coords.latitude), longitude: round6(position.coords.longitude) };
  } catch {
    return null;
  }
}

/** Voice notes stop by themselves at this length (Gagan, Dec 2026: 30 s, like videos). */
export const VOICE_MAX_SECONDS = 30;

/**
 * Keep a just-recorded voice note until it is sent: the recorder's file
 * (phones: an .m4a in the cache) or `blob:` link (web) is copied where the
 * phone won't clear it. On the web the browser decides the format (Chrome
 * WebM, Safari MPEG-4), so `blobType` says which. Like a video it is its
 * own original, so it also goes to the farm's Google Drive.
 */
export async function keepVoice(uri: string, blobType?: string): Promise<PendingPhoto> {
  const { type, ext } = voiceType(blobType);
  const kept = await keepPhoto(uri, newClientId(), ext);
  return { uri: kept, mimeType: type, takenAt: localIso(new Date()), original: kept, originalType: type };
}
