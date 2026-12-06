import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { keepPhoto, readPhoto } from './photoFiles';
import { exifMeta, localIso, type PhotoMeta } from './photoMeta';
import type { PendingPhoto } from './outbox';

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

/** Most photos picked from the gallery at once. */
export const GALLERY_MAX = 10;

/**
 * Photos already on the phone (its gallery / photo library), several at
 * once, each shrunk and kept like a camera photo. [] when cancelled.
 */
export async function pickFromGallery(): Promise<PendingPhoto[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], quality: 1, exif: true, allowsMultipleSelection: true, selectionLimit: GALLERY_MAX, orderedSelection: true,
  });
  if (result.canceled) return [];
  const out: PendingPhoto[] = [];
  // One at a time: shrinking several big photos at once can run a cheap phone out of memory.
  for (const asset of result.assets.slice(0, GALLERY_MAX)) out.push(await keepPicked(asset, false));
  return out;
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
