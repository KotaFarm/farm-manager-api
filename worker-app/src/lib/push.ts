import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { api } from './api';
import { farmCan } from './permissions';
import { KEYS, load, remove, save } from './storage';
import type { MemberFarm, PushPrefs } from './types';

/**
 * Push notifications for Owners and Managers: "New harvest" / "New sale"
 * when someone else's entry reaches the server, and "New expense" /
 * "Expense changed" / "Expense deleted" when someone else changes one (`src/modules/notifications`
 * in the API). The phone registers its Expo push address with
 * `PUT /push-devices` after sign-in, keeps it and its switches under
 * `KEYS.push`, and removes it on sign-out. Tapping a notification opens
 * the screen in its `data.url`. Phones only: `push.web.ts` turns all of
 * this off in the web app.
 */

export type PushTopic = 'harvests' | 'sales' | 'expenses';

/** 'on': allowed; 'ask': not asked yet; 'blocked': refused (only phone Settings can change it). */
export type PushPermission = 'on' | 'ask' | 'blocked';

export const pushSupported = true;

// Show a notification even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Does this person's role get any notifications (Owners and Managers)? */
export function getsNotifications(farm: MemberFarm | null): boolean {
  return farmCan(farm, 'field:write') || farmCan(farm, 'sales:write');
}

export async function pushPermission(): Promise<PushPermission> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'on';
  return p.canAskAgain ? 'ask' : 'blocked';
}

/** Ask the phone (once; after a "Don't allow" only Settings can change it). */
async function allowed(ask: boolean): Promise<boolean> {
  const now = await pushPermission();
  if (now === 'on') return true;
  if (!ask || now === 'blocked') return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** The phone's Expo push address. */
async function phoneAddress(): Promise<string> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Farm news',
      // The lint rule can't see enums re-exported through the package's `export *`.
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/**
 * Register this phone with the server (asking for permission when `ask`).
 * Returns its switches, or null when notifications aren't allowed.
 */
export async function registerPush(authToken: string, ask: boolean): Promise<PushPrefs | null> {
  if (!(await allowed(ask))) return null;
  const token = await phoneAddress();
  const prefs = await api.savePushDevice(authToken, { token, platform: Platform.OS as 'ios' | 'android' });
  await save(KEYS.push, prefs);
  return prefs;
}

/** The switches saved on this phone, or null before it registered. */
export function savedPush(): Promise<PushPrefs | null> {
  return load<PushPrefs>(KEYS.push);
}

/** Turn one kind of notification on or off for this phone. */
export async function setPushTopic(authToken: string, topic: PushTopic, on: boolean): Promise<PushPrefs> {
  const saved = await savedPush();
  if (!saved) throw new Error('Turn on notifications first');
  const prefs = await api.savePushDevice(authToken, {
    token: saved.token,
    platform: Platform.OS as 'ios' | 'android',
    [topic]: on,
  });
  await save(KEYS.push, prefs);
  return prefs;
}

/** Sign-out: stop notifications to this phone. No signal: forgotten here anyway. */
export async function forgetPush(authToken: string | null): Promise<void> {
  const saved = await savedPush();
  await remove(KEYS.push);
  if (!saved || !authToken) return;
  await api.removePushDevice(authToken, saved.token).catch(() => undefined);
}

/**
 * Workers (PIN sign-in): register this phone for their Monday "your week"
 * message (`PUT /worker-push`; Gagan, Dec 2026: about their own week
 * only). Asks the phone's permission the first time. Returns whether it
 * registered.
 */
export async function registerWorkerPush(authToken: string): Promise<boolean> {
  if (!(await allowed(true))) return false;
  const token = await phoneAddress();
  await api.saveWorkerPush(authToken, { token, platform: Platform.OS as 'ios' | 'android' });
  await save(KEYS.workerPush, token);
  return true;
}

/** Worker sign-out: stop the Monday message to this phone. No signal: forgotten here anyway. */
export async function forgetWorkerPush(authToken: string): Promise<void> {
  const token = await load<string>(KEYS.workerPush);
  await remove(KEYS.workerPush);
  if (!token) return;
  await api.removeWorkerPush(authToken, token).catch(() => undefined);
}

/** Phone Settings, where a refused permission can be turned back on. */
export function openPhoneSettings(): Promise<void> {
  return Linking.openSettings();
}

/**
 * Calls `open` with the screen a tapped notification points at, including
 * the tap that started the app. Returns the unsubscribe.
 */
export function onNotificationOpen(open: (path: string) => void): () => void {
  const go = (r: Notifications.NotificationResponse | null) => {
    const url = r?.notification.request.content.data?.url;
    // Only our own screens: never a web address.
    if (typeof url === 'string' && url.startsWith('/')) open(url);
  };
  go(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
