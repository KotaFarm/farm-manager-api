import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { usePhotoFeed } from '../../src/lib/usePhotoFeed';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { photoFeed: jest.fn() } }));
const mockFeed = api.photoFeed as jest.Mock;
const item = (id: string, date: string) => ({ id, kind: 'work', url: `https://p/${id}.jpg`, caption: null, date, takenAt: date, by: 'Ramesh', title: 'Weeding', where: null, note: null, entryId: '1' });

beforeEach(async () => {
  await AsyncStorage.clear();
  mockFeed.mockReset();
  ownerState.farm = ownerFarm;
  ownerState.token.mockReset().mockResolvedValue('gtok');
});

test('loads the last 30 days; "Show older" adds the 30 days before, keeping the kind', async () => {
  mockFeed.mockResolvedValueOnce({ from: '2026-11-03', to: '2026-12-02', items: [item('a', '2026-12-01')], more: false });
  const { result } = await renderHook(() => usePhotoFeed('work'));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(mockFeed).toHaveBeenCalledWith('gtok', 'f1', { kind: 'work' });
  expect(result.current.from).toBe('2026-11-03');

  mockFeed.mockResolvedValueOnce({ from: '2026-10-03', to: '2026-11-02', items: [item('b', '2026-10-20')], more: false });
  await act(() => result.current.showOlder());
  expect(mockFeed).toHaveBeenLastCalledWith('gtok', 'f1', { to: '2026-11-02', from: '2026-10-04', kind: 'work' });
  expect(result.current.items?.map((i) => i.id)).toEqual(['a', 'b']);
  expect(result.current.from).toBe('2026-10-03');
  expect(result.current.loadingOlder).toBe(false);
});

test('no signal: calm offline state, retried; a refusal is an error; older photos that fail say so', async () => {
  mockFeed.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const a = await renderHook(() => usePhotoFeed());
  await waitFor(() => expect(a.result.current.offline).toBe(true));
  expect(a.result.current.error).toBeNull();
  expect(a.result.current.items).toBeNull();
  await a.unmount();

  mockFeed.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const b = await renderHook(() => usePhotoFeed());
  await waitFor(() => expect(b.result.current.error).toBe('Not allowed'));
  await b.unmount();

  mockFeed.mockResolvedValueOnce({ from: '2026-11-03', to: '2026-12-02', items: [], more: false });
  const c = await renderHook(() => usePhotoFeed());
  await waitFor(() => expect(c.result.current.items).toEqual([]));
  mockFeed.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  await act(() => c.result.current.showOlder());
  expect(c.result.current.error).toBe('No signal: try again later');
  mockFeed.mockRejectedValueOnce(new ApiError('Bad range', 400));
  await act(() => c.result.current.showOlder());
  expect(c.result.current.error).toBe('Bad range');
});

test('without Field access, or before anything loaded, nothing is asked', async () => {
  ownerState.farm = { ...ownerFarm, permissions: ['sales:read'] };
  const { result } = await renderHook(() => usePhotoFeed());
  await act(() => result.current.showOlder());
  expect(mockFeed).not.toHaveBeenCalled();
  expect(result.current.items).toBeNull();
  ownerState.farm = null;
  await renderHook(() => usePhotoFeed());
  expect(mockFeed).not.toHaveBeenCalled();
});

test('older photos for another kind are not mixed in', async () => {
  mockFeed.mockResolvedValue({ from: '2026-11-03', to: '2026-12-02', items: [item('a', '2026-12-01')], more: false });
  const { result, rerender } = await renderHook(({ kind }: { kind: 'work' | null }) => usePhotoFeed(kind), { initialProps: { kind: 'work' } });
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  await act(() => result.current.showOlder());
  expect(result.current.items).toHaveLength(2);
  await rerender({ kind: null });
  await waitFor(() => expect(result.current.items).toHaveLength(1));
});
