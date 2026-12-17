import AsyncStorage from '@react-native-async-storage/async-storage';
import { peekingAs } from './preview';

/** Everything the app keeps on the phone, so it works without signal. */
export const KEYS = {
  device: 'farmwork.device',
  session: 'farmwork.session',
  catalog: 'farmwork.catalog',
  outbox: 'farmwork.outbox',
  ownerFarm: 'farmwork.ownerFarm',
  /** The signed-in owner's name, so the app opens with it even offline. */
  ownerName: 'farmwork.ownerName',
  /** Set while a worker's "Link Google" trip to Google is under way: their worker token. */
  linkGoogle: 'farmwork.linkGoogle',
  /** The owner's Today numbers (harvest kg, hours), per farm: `${today}.${farmId}`. */
  today: 'farmwork.today',
  /** Saved copies of screen reads (useSaved): `${reads}.<what>.<farm or worker>...`. */
  reads: 'farmwork.read',
  /** Worker screens' language: 'hi' | 'en' | 'both'. */
  lang: 'farmwork.lang',
  /** PIN length per worker id, so the number pad logs in on the last digit. */
  pinLengths: 'farmwork.pinLengths',
  /** This phone's notification address and switches (`PushPrefs`), while an owner is signed in. */
  push: 'farmwork.push',
  /** What "Needs attention" showed when the owner closed it, per farm: `${attentionSeen}.${farmId}`. */
  attentionSeen: 'farmwork.attentionSeen',
  /** Weeks whose trophy celebration this phone has shown: `${trophySeen}.<farm>.<person>.<Monday>` = true. */
  trophySeen: 'farmwork.trophySeen',
  /** Weeks whose "your week" card a worker closed: `${weekSeen}.<farm>.<worker>.<Monday>` = true. */
  weekSeen: 'farmwork.weekSeen',
  /** The Expo push address this phone registered for the signed-in worker's Monday message. */
  workerPush: 'farmwork.workerPush',
  /** Screen visits and actions waiting to be sent (`UsageEvent[]`, lib/usage.ts). */
  usage: 'farmwork.usage',
  /** The first-time intro (`IntroState`, lib/intro.ts): waiting after a sign-in, and who has seen it. */
  intro: 'farmwork.intro',
  /** Feature tips each person has seen (`Record<person, id[]>`, lib/whatsNew.ts). */
  whatsNew: 'farmwork.whatsNew',
  /** Full-size photos waiting to go to Google Drive (`DriveOriginal[]`, lib/driveOriginals.ts). */
  driveOriginals: 'farmwork.driveOriginals',
  /** This phone's "AI fills the harvest form from the scale photo" switch (boolean, on by default). */
  harvestAutofill: 'farmwork.harvestAutofill',
} as const;

/**
 * Saved copies of what the signed-in person's farm reads answer. While the
 * Owner views the app as one person (`peekingAs`), those answers are that
 * person's, so they are neither shown from nor written to the Owner's copies.
 */
const FARM_COPIES = ['farmwork.read', 'farmwork.today', 'farmwork.records.'];

function farmCopyDuringPeek(key: string): boolean {
  return peekingAs() !== null && FARM_COPIES.some((p) => key.startsWith(p));
}

export async function load<T>(key: string): Promise<T | null> {
  if (farmCopyDuringPeek(key)) return null;
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null; // corrupted value: behave as if nothing was saved
  }
}

export async function save(key: string, value: unknown): Promise<void> {
  if (farmCopyDuringPeek(key)) return;
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function remove(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}

/** Forget every saved copy whose key starts with `prefix` (e.g. on sign-out). */
export async function removeAll(prefix: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(prefix)));
}
