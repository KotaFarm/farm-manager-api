import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { useAttentionDismissal } from '../../src/lib/attention';
import { KEYS } from '../../src/lib/storage';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('useAttentionDismissal', () => {
  test('hidden while the phone copy loads, shown once it has loaded with nothing closed', async () => {
    const items = [{ key: 'due', count: 2 }];
    const { result } = await renderHook(() => useAttentionDismissal('1', items));
    await act(async () => undefined);
    expect(result.current.hidden).toBe(false);
  });

  test('closed per farm, saved on the phone', async () => {
    const items = [{ key: 'due', count: 2 }];
    const { result, rerender } = await renderHook(({ farm }: { farm: string }) => useAttentionDismissal(farm, items), { initialProps: { farm: '1' } });
    await act(async () => undefined);
    await act(async () => result.current.dismiss());
    expect(result.current.hidden).toBe(true);
    expect(JSON.parse((await AsyncStorage.getItem(`${KEYS.attentionSeen}.1`))!)).toEqual({ due: 2 });
    await rerender({ farm: '2' });
    await act(async () => undefined);
    expect(result.current.hidden).toBe(false);
  });

  test('a load that ends after the screen closed is ignored', async () => {
    let answer: (v: string | null) => void = () => undefined;
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockReturnValueOnce(new Promise((ok) => (answer = ok)));
    const { result, unmount } = await renderHook(() => useAttentionDismissal('1', []));
    expect(result.current.hidden).toBe(true);
    await unmount();
    await act(async () => answer(null));
    getItem.mockRestore();
  });
});
