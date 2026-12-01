import { renderHook } from '@testing-library/react-native';
import { ApiError } from '../../src/lib/api';
import { OFFLINE_RETRY_MS, readFailure, useRetryWhileOffline } from '../../src/lib/offline';

test('no signal or a server hiccup means offline; anything else is an error', () => {
  expect(readFailure(new ApiError('No internet connection', 0))).toEqual({ error: null, offline: true });
  expect(readFailure(new ApiError('Server error', 502))).toEqual({ error: null, offline: true });
  expect(readFailure(new ApiError('Not allowed', 403))).toEqual({ error: 'Not allowed', offline: false });
  expect(readFailure(new Error('Signed out'))).toEqual({ error: 'Signed out', offline: false });
});

test('tries again every so often while offline, and stops once back', async () => {
  jest.useFakeTimers();
  const refresh = jest.fn();
  const hook = await renderHook(({ offline }: { offline: boolean }) => useRetryWhileOffline(offline, refresh), { initialProps: { offline: true } });
  jest.advanceTimersByTime(OFFLINE_RETRY_MS * 2);
  expect(refresh).toHaveBeenCalledTimes(2);
  await hook.rerender({ offline: false });
  jest.advanceTimersByTime(OFFLINE_RETRY_MS * 3);
  expect(refresh).toHaveBeenCalledTimes(2);
  await hook.unmount();
  jest.useRealTimers();
});
