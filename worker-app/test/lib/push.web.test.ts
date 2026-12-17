import * as push from '../../src/lib/push.web';

test('the web app gets no notifications', async () => {
  expect(push.pushSupported).toBe(false);
  expect(push.getsNotifications({ id: 'f1', name: 'K', slug: 'k', role: 'owner' })).toBe(false);
  expect(await push.pushPermission()).toBe('blocked');
  expect(await push.registerPush('gtok', true)).toBeNull();
  expect(await push.savedPush()).toBeNull();
  await expect(push.setPushTopic('gtok', 'sales', true)).rejects.toThrow('phone app');
  await expect(push.forgetPush('gtok')).resolves.toBeUndefined();
  expect(await push.registerWorkerPush('wtok')).toBe(false);
  await expect(push.forgetWorkerPush('wtok')).resolves.toBeUndefined();
  await expect(push.openPhoneSettings()).resolves.toBeUndefined();
  const stop = push.onNotificationOpen(jest.fn());
  expect(stop()).toBeUndefined();
});
