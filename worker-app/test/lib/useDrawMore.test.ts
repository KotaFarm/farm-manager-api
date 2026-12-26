import { act, renderHook } from '@testing-library/react-native';
import { useDrawMore } from '../../src/lib/useDrawMore';

const at = (y: number, height: number) =>
  ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { height, width: 300 }, layoutMeasurement: { height: 800, width: 300 } } }) as never;

test('one page more near the end, once per list height however many scroll events come', async () => {
  const { result } = await renderHook(() => useDrawMore(10));
  await act(() => result.current.onScroll(at(100, 3000)));
  expect(result.current.shown).toBe(10);
  await act(() => {
    result.current.onScroll(at(1700, 3000));
    result.current.onScroll(at(1720, 3000));
    result.current.onScroll(at(1740, 3000));
  });
  expect(result.current.shown).toBe(20);
  await act(() => result.current.onScroll(at(4700, 6000)));
  expect(result.current.shown).toBe(30);
  await act(() => result.current.drawMore());
  expect(result.current.shown).toBe(40);
});
