import { Linking, Share } from 'react-native';
import { DEFAULT_FARM } from './config';

/** Where workers open the app (the web address works on any phone). */
export const APP_URL = (process.env.EXPO_PUBLIC_APP_URL || 'https://kovana-farm-app.vercel.app').replace(/\/+$/, '');

/**
 * What an owner sends a new worker: where to go and, for any farm but the
 * default one (whose workers need no code), the farm code.
 */
export function joinMessage(farmName: string, code: string, slug?: string): string {
  if (slug === DEFAULT_FARM) {
    return `${farmName}: open ${APP_URL} on your phone, tap "Sign in with PIN", then pick your name and type your PIN.`;
  }
  return `${farmName}: open ${APP_URL} on your phone, tap "Sign in with PIN", then press and hold "Tap your name", type the farm code ${code}, then pick your name and type your PIN.`;
}

/** Opens WhatsApp with the text ready to send (the owner picks who). */
export function shareOnWhatsApp(text: string): Promise<void> {
  return Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`);
}

/**
 * Copies the text where the browser allows it. Elsewhere (phone apps) it
 * opens the phone's share sheet instead, which has Copy. Resolves to true
 * when it was copied.
 */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator?.clipboard;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Not allowed here: fall back to the share sheet.
    }
  }
  await Share.share({ message: text });
  return false;
}
