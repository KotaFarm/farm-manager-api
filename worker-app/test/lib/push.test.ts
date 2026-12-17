import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import { api } from '../../src/lib/api';
import {
  forgetPush,
  forgetWorkerPush,
  getsNotifications,
  onNotificationOpen,
  openPhoneSettings,
  pushPermission,
  pushSupported,
  registerPush,
  registerWorkerPush,
  savedPush,
  setPushTopic,
} from '../../src/lib/push';
import { KEYS } from '../../src/lib/storage';
import { notifications } from '../mocks/expo-notifications';

jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { savePushDevice: jest.fn(), removePushDevice: jest.fn(), saveWorkerPush: jest.fn(), removeWorkerPush: jest.fn() },
}));
const mockConstants: { expoConfig: unknown; easConfig: unknown } = { expoConfig: { extra: { eas: { projectId: 'p1' } } }, easConfig: null };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConstants.expoConfig;
    },
    get easConfig() {
      return mockConstants.easConfig;
    },
  },
}));
const savePushDevice = api.savePushDevice as jest.Mock;
const removePushDevice = api.removePushDevice as jest.Mock;
const TOKEN = 'ExponentPushToken[phone1]';
const farm = (role: string) => ({ id: 'f1', name: 'Kovana', slug: 'kovana', role });

beforeEach(async () => {
  await AsyncStorage.clear();
  savePushDevice.mockReset().mockImplementation(async (_t: string, d: { token: string; harvests?: boolean; sales?: boolean }) => ({
    token: d.token,
    harvests: d.harvests ?? true,
    sales: d.sales ?? true,
  }));
  removePushDevice.mockReset().mockResolvedValue({ deleted: true });
  notifications.permission = { granted: false, canAskAgain: true };
  notifications.requestPermissionsAsync.mockClear().mockResolvedValue({ granted: true, canAskAgain: true });
  notifications.getExpoPushTokenAsync.mockClear();
  notifications.setNotificationChannelAsync.mockClear();
  notifications.listeners = [];
  notifications.lastResponse = null;
  Platform.OS = 'ios';
});

test('phones show notifications even while the app is open', () => {
  expect(pushSupported).toBe(true);
  const handler = notifications.setNotificationHandler.mock.calls[0][0] as { handleNotification: () => Promise<unknown> };
  return expect(handler.handleNotification()).resolves.toMatchObject({ shouldShowBanner: true, shouldPlaySound: true });
});

test('only Owners and Managers get notifications', () => {
  expect(getsNotifications(farm('owner'))).toBe(true);
  expect(getsNotifications(farm('manager'))).toBe(true);
  expect(getsNotifications(farm('viewer'))).toBe(false);
  expect(getsNotifications(farm('office'))).toBe(false);
  expect(getsNotifications(null)).toBe(false);
});

test('permission: on, not asked yet, or blocked', async () => {
  expect(await pushPermission()).toBe('ask');
  notifications.permission = { granted: true, canAskAgain: true };
  expect(await pushPermission()).toBe('on');
  notifications.permission = { granted: false, canAskAgain: false };
  expect(await pushPermission()).toBe('blocked');
});

test('register asks once, sends the phone address and keeps the switches', async () => {
  const prefs = await registerPush('gtok', true);
  expect(notifications.requestPermissionsAsync).toHaveBeenCalled();
  expect(notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'p1' });
  expect(savePushDevice).toHaveBeenCalledWith('gtok', { token: TOKEN, platform: 'ios' });
  expect(prefs).toEqual({ token: TOKEN, harvests: true, sales: true });
  expect(await savedPush()).toEqual(prefs);
  expect(notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
});

test('the project id also comes from the build when the config has none', async () => {
  notifications.permission = { granted: true, canAskAgain: true };
  mockConstants.expoConfig = null;
  mockConstants.easConfig = { projectId: 'p2' };
  await registerPush('gtok', false);
  expect(notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'p2' });
  mockConstants.expoConfig = { extra: { eas: { projectId: 'p1' } } };
  mockConstants.easConfig = null;
});

test('Android gets a notification channel first', async () => {
  Platform.OS = 'android';
  notifications.permission = { granted: true, canAskAgain: true };
  await registerPush('gtok', false);
  expect(notifications.setNotificationChannelAsync).toHaveBeenCalled();
  expect(savePushDevice).toHaveBeenCalledWith('gtok', { token: TOKEN, platform: 'android' });
});

test('register does nothing without permission', async () => {
  expect(await registerPush('gtok', false)).toBeNull();
  expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  notifications.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
  expect(await registerPush('gtok', true)).toBeNull();
  notifications.permission = { granted: false, canAskAgain: false };
  expect(await registerPush('gtok', true)).toBeNull();
  expect(savePushDevice).not.toHaveBeenCalled();
});

test('switching one kind off sends only that and keeps the answer', async () => {
  await expect(setPushTopic('gtok', 'sales', false)).rejects.toThrow('Turn on notifications first');
  await registerPush('gtok', true);
  const prefs = await setPushTopic('gtok', 'sales', false);
  expect(savePushDevice).toHaveBeenLastCalledWith('gtok', { token: TOKEN, platform: 'ios', sales: false });
  expect(prefs.sales).toBe(false);
  expect((await savedPush())?.sales).toBe(false);
});

test('sign-out forgets the phone here and on the server, even with no signal', async () => {
  await forgetPush('gtok');
  expect(removePushDevice).not.toHaveBeenCalled();
  await registerPush('gtok', true);
  await forgetPush('gtok');
  expect(removePushDevice).toHaveBeenCalledWith('gtok', TOKEN);
  expect(await AsyncStorage.getItem(KEYS.push)).toBeNull();
  await registerPush('gtok', true);
  removePushDevice.mockRejectedValueOnce(new Error('offline'));
  await forgetPush('gtok');
  expect(await savedPush()).toBeNull();
  await registerPush('gtok', true);
  await forgetPush(null);
  expect(await savedPush()).toBeNull();
});

test('a worker\'s phone registers for the Monday message and is forgotten at sign-out, even with no signal', async () => {
  const saveWorker = api.saveWorkerPush as jest.Mock;
  const removeWorker = api.removeWorkerPush as jest.Mock;
  saveWorker.mockReset().mockResolvedValue({ token: TOKEN });
  removeWorker.mockReset().mockResolvedValue(undefined);
  notifications.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
  expect(await registerWorkerPush('wtok')).toBe(false);
  expect(saveWorker).not.toHaveBeenCalled();
  await forgetWorkerPush('wtok');
  expect(removeWorker).not.toHaveBeenCalled();
  expect(await registerWorkerPush('wtok')).toBe(true);
  expect(saveWorker).toHaveBeenCalledWith('wtok', { token: TOKEN, platform: 'ios' });
  expect(await AsyncStorage.getItem(KEYS.workerPush)).toBe(JSON.stringify(TOKEN));
  removeWorker.mockRejectedValueOnce(new Error('offline'));
  await forgetWorkerPush('wtok');
  expect(removeWorker).toHaveBeenCalledWith('wtok', TOKEN);
  expect(await AsyncStorage.getItem(KEYS.workerPush)).toBeNull();
});

test('opens phone settings', async () => {
  const spy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await openPhoneSettings();
  expect(spy).toHaveBeenCalled();
});

test('a tapped notification opens its screen, also when it started the app; never a web address', () => {
  const tap = (url: unknown) => ({ notification: { request: { content: { data: { url } } } } });
  notifications.lastResponse = tap('/harvests');
  const open = jest.fn();
  const stop = onNotificationOpen(open);
  expect(open).toHaveBeenCalledWith('/harvests');
  notifications.listeners[0](tap('/sales?sale=7'));
  notifications.listeners[0](tap('https://evil.example'));
  notifications.listeners[0](tap(undefined));
  notifications.listeners[0]({ notification: { request: { content: {} } } });
  expect(open.mock.calls).toEqual([['/harvests'], ['/sales?sale=7']]);
  stop();
  expect(notifications.remove).toHaveBeenCalled();
});
