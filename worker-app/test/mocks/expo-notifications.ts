/**
 * Stand-in for expo-notifications (set for every test in `test/setup.ts`).
 * Permission is "not asked yet" by default; tests change `notifications.*`.
 */
export const notifications = {
  permission: { granted: false, canAskAgain: true },
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  getExpoPushTokenAsync: jest.fn(async (_o?: unknown) => ({ data: 'ExponentPushToken[phone1]' })),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationHandler: jest.fn(),
  lastResponse: null as unknown,
  listeners: [] as ((r: unknown) => void)[],
  remove: jest.fn(),
};

declare const module: { exports: unknown };
module.exports = {
  notifications,
  AndroidImportance: { HIGH: 4 },
  getPermissionsAsync: async () => notifications.permission,
  requestPermissionsAsync: () => notifications.requestPermissionsAsync(),
  getExpoPushTokenAsync: (o: unknown) => notifications.getExpoPushTokenAsync(o),
  setNotificationChannelAsync: () => notifications.setNotificationChannelAsync(),
  setNotificationHandler: (h: unknown) => notifications.setNotificationHandler(h),
  getLastNotificationResponse: () => notifications.lastResponse,
  addNotificationResponseReceivedListener: (fn: (r: unknown) => void) => {
    notifications.listeners.push(fn);
    return { remove: notifications.remove };
  },
};
