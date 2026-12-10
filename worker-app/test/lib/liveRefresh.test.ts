import { AppState } from 'react-native';
import { LIVE_REFRESH_MS, whileOpen } from '../../src/lib/liveRefresh';

const was = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
const setState = (value: string) => Object.defineProperty(AppState, 'currentState', { value, configurable: true });

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(AppState, 'currentState', was);
});

test('an open screen fetches again on coming back and every few minutes, never in the background', () => {
  const listeners: ((s: string) => void)[] = [];
  const remove = jest.fn();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, fn) => {
    listeners.push(fn as (s: string) => void);
    return { remove };
  });
  const refresh = jest.fn();
  setState('active');
  const stop = whileOpen(refresh);

  listeners[0]('background');
  expect(refresh).not.toHaveBeenCalled();
  listeners[0]('active');
  expect(refresh).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(2);
  setState('background');
  jest.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(2);

  stop();
  expect(remove).toHaveBeenCalled();
  setState('active');
  jest.advanceTimersByTime(LIVE_REFRESH_MS);
  expect(refresh).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});
