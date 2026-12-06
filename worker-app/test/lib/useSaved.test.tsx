import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { KEYS, removeAll } from '../../src/lib/storage';
import { useSaved } from '../../src/lib/useSaved';

beforeEach(async () => {
  await AsyncStorage.clear();
});

test('shows the copy saved last time, then saves what the server says', async () => {
  await AsyncStorage.setItem('k', JSON.stringify(['old']));
  const { result } = await renderHook(() => useSaved<string[]>('k', []));
  await waitFor(() => expect(result.current[0]).toEqual(['old']));
  await act(async () => result.current[1](['new']));
  expect(result.current[0]).toEqual(['new']);
  await waitFor(async () => expect(await AsyncStorage.getItem('k')).toBe('["new"]'));
});

test("an answer that arrived first is never replaced by the saved copy", async () => {
  await AsyncStorage.setItem('k', JSON.stringify('saved'));
  const { result } = await renderHook(() => useSaved('k', 'empty'));
  await act(async () => result.current[1]('fresh'));
  await new Promise((r) => setTimeout(r, 10));
  expect(result.current[0]).toBe('fresh');
});

test('with no key (nobody signed in) nothing is read or saved', async () => {
  const { result } = await renderHook(() => useSaved<number | null>(null, null));
  await act(async () => result.current[1](3));
  expect(result.current[0]).toBe(3);
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

test('a saved copy that arrives after the screen closed is ignored', async () => {
  let arrive: (raw: string) => void = () => undefined;
  const slow = jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(() => new Promise((r) => (arrive = r)));
  const { result, unmount } = await renderHook(() => useSaved('k', 'empty'));
  await unmount();
  await act(async () => arrive(JSON.stringify('saved')));
  expect(result.current[0]).toBe('empty');
  slow.mockRestore();
});

test('removeAll forgets saved reads only', async () => {
  await AsyncStorage.multiSet([[`${KEYS.reads}.a`, '1'], [`${KEYS.reads}.b.c`, '2'], [KEYS.device, '3']]);
  await removeAll(KEYS.reads);
  expect(await AsyncStorage.getAllKeys()).toEqual([KEYS.device]);
});

test("a new key never shows the old key's value, and a late answer for the old key stays with it", async () => {
  // Hours: "This month" → "This year" with no signal used to show the month's numbers labelled as the year.
  const { result, rerender } = await renderHook(({ k }: { k: string }) => useSaved<number | null>(k, null), { initialProps: { k: 'month' } });
  await act(async () => result.current[1](12));
  const setMonth = result.current[1];
  await rerender({ k: 'year' });
  expect(result.current[0]).toBeNull();
  // The month's answer arrives late: the year's screen is untouched.
  await act(async () => setMonth(13));
  expect(result.current[0]).toBeNull();
  await act(async () => result.current[1](140));
  expect(result.current[0]).toBe(140);
  // Back to the month: its own latest value.
  await rerender({ k: 'month' });
  expect(result.current[0]).toBe(13);
});
