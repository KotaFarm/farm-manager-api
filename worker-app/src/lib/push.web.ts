import type { MemberFarm, PushPrefs } from './types';

/** The web app gets no push notifications (see push.ts): everything here is off. */
export type PushTopic = 'harvests' | 'sales';
export type PushPermission = 'on' | 'ask' | 'blocked';

export const pushSupported = false;

export function getsNotifications(_farm: MemberFarm | null): boolean {
  return false;
}

export async function pushPermission(): Promise<PushPermission> {
  return 'blocked';
}

export async function registerPush(_authToken: string, _ask: boolean): Promise<PushPrefs | null> {
  return null;
}

export async function savedPush(): Promise<PushPrefs | null> {
  return null;
}

export async function setPushTopic(_authToken: string, _topic: PushTopic, _on: boolean): Promise<PushPrefs> {
  throw new Error('Notifications work in the phone app');
}

export async function forgetPush(_authToken: string | null): Promise<void> {}

export async function registerWorkerPush(_authToken: string): Promise<boolean> {
  return false;
}

export async function forgetWorkerPush(_authToken: string): Promise<void> {}

export async function openPhoneSettings(): Promise<void> {}

export function onNotificationOpen(_open: (path: string) => void): () => void {
  return () => undefined;
}
