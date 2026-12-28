import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { usePhotoAlbums, usePhotoSearch } from '../../src/lib/usePhotoSearch';
import type { PhotoQuery } from '../../src/lib/types';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { photoSearch: jest.fn(), photoAlbums: jest.fn() } }));
const { photoSearch, photoAlbums } = api as unknown as Record<string, jest.Mock>;
const page = (ids: string[], nextCursor: string | null = null) => ({ items: ids.map((id) => ({ id })), total: ids.length, nextCursor });
const noSignal = () => new ApiError('No internet connection', 0);

beforeEach(async () => {
  await AsyncStorage.clear();
  photoSearch.mockReset();
  photoAlbums.mockReset();
  ownerState.farm = ownerFarm;
  ownerState.token.mockReset().mockResolvedValue('gtok');
});

test('typing asks once, for the last words; the old results never show under new words', async () => {
  photoSearch.mockResolvedValue(page(['a']));
  const { result, rerender } = await renderHook((q: PhotoQuery) => usePhotoSearch(q), { initialProps: {} });
  await rerender({ q: 'o' });
  await rerender({ q: 'ok' });
  await rerender({ q: 'Okra ' });
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(photoSearch).toHaveBeenCalledTimes(1);
  expect(photoSearch.mock.calls[0][2]).toMatchObject({ q: 'okra' });
  await rerender({ q: 'okra o' });
  expect(result.current.items).toBeNull();
});

test('nothing chosen asks nothing', async () => {
  const { result } = await renderHook(() => usePhotoSearch({}));
  await act(() => result.current.refresh());
  await act(() => result.current.more());
  expect(photoSearch).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ items: null, total: 0, error: null, offline: false });
});

test('next pages are added once each; a failed one can be tried again', async () => {
  photoSearch.mockResolvedValueOnce(page(['a'], 'c1'));
  const { result } = await renderHook(() => usePhotoSearch({ cropId: '5' }));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  photoSearch.mockRejectedValueOnce(noSignal());
  await act(() => result.current.more());
  expect(result.current.items).toHaveLength(1);
  photoSearch.mockResolvedValueOnce(page(['b'], 'c2'));
  await act(async () => void (await Promise.all([result.current.more(), result.current.more()])));
  expect(photoSearch).toHaveBeenCalledTimes(3);
  photoSearch.mockResolvedValueOnce(page(['c']));
  await act(() => result.current.more());
  expect(photoSearch.mock.calls[3][2]).toMatchObject({ cropId: '5', cursor: 'c2' });
  expect(result.current.items?.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  await act(() => result.current.more());
  expect(photoSearch).toHaveBeenCalledTimes(4);
});

test('an album opened before shows with no signal', async () => {
  photoSearch.mockResolvedValueOnce(page(['a']));
  const first = await renderHook(() => usePhotoSearch({ starred: true }));
  await waitFor(() => expect(first.result.current.items).toHaveLength(1));
  await first.unmount();
  photoSearch.mockRejectedValue(noSignal());
  const { result } = await renderHook(() => usePhotoSearch({ starred: true }));
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.items).toHaveLength(1);
});

test('albums: the saved copy stays when there is no signal; only for people who see the field', async () => {
  const albums = { crops: [], places: [], months: [], starred: { count: 0, covers: [] } };
  photoAlbums.mockResolvedValueOnce(albums);
  const { result } = await renderHook(() => usePhotoAlbums());
  await act(() => result.current.refresh());
  expect(result.current.albums).toEqual(albums);
  photoAlbums.mockRejectedValueOnce(noSignal());
  await act(() => result.current.refresh());
  expect(result.current.albums).toEqual(albums);
  ownerState.farm = { ...ownerFarm, role: 'office', permissions: ['team:write'] };
  const other = await renderHook(() => usePhotoAlbums());
  await act(() => other.result.current.refresh());
  const search = await renderHook(() => usePhotoSearch({ cropId: '5' }));
  expect(search.result.current.items).toBeNull();
  expect(photoAlbums).toHaveBeenCalledTimes(2);
  expect(photoSearch).not.toHaveBeenCalled();
});
