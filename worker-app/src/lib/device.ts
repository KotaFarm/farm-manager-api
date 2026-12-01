import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import type { PendingPhoto } from './outbox';

/** Phone features: ids, camera, location. Thin wrappers so screens stay simple. */

export function newClientId(): string {
  return randomUUID();
}

/** Camera if allowed, else the photo library. null if the worker cancels. */
export async function pickPhoto(): Promise<PendingPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5 };
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  const result = granted
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, mimeType: asset.mimeType ?? 'image/jpeg' };
}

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
