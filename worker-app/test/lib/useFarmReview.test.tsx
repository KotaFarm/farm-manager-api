import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { REVIEW_KEEP_MS, reviewGotAt, useFarmReview, useReviewSeen } from '../../src/lib/useFarmReview';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { farmReview: jest.fn() } }));
const mockApi = api as unknown as { farmReview: jest.Mock };

const view = { on: true, review: null };

beforeEach(async () => {
  await AsyncStorage.clear();
  reviewGotAt.clear();
  mockApi.farmReview.mockReset().mockResolvedValue(view);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('Owners and Managers load the latest review', async () => {
  const { result } = await renderHook(() => useFarmReview());
  await waitFor(() => expect(result.current.view).toEqual(view));
  expect(result.current.allowed).toBe(true);
  expect(mockApi.farmReview).toHaveBeenCalledWith('gtok', 'f1');
  ownerState.farm = managerFarm;
  const manager = await renderHook(() => useFarmReview());
  expect(manager.result.current.allowed).toBe(true);
});

test('opening again within the hour uses the copy; later, or with no copy left, it asks again', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000_000);
  const first = await renderHook(() => useFarmReview());
  await waitFor(() => expect(first.result.current.view).toEqual(view));
  const again = await renderHook(() => useFarmReview());
  await waitFor(() => expect(again.result.current.view).toEqual(view));
  expect(mockApi.farmReview).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_000_000_000_000 + REVIEW_KEEP_MS);
  await renderHook(() => useFarmReview());
  await waitFor(() => expect(mockApi.farmReview).toHaveBeenCalledTimes(2));
  await AsyncStorage.clear(); // signed out and in again
  await renderHook(() => useFarmReview());
  await waitFor(() => expect(mockApi.farmReview).toHaveBeenCalledTimes(3));
  now.mockRestore();
});

test('no signal: offline, then a good retry clears it; a refused read is an error', async () => {
  mockApi.farmReview.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useFarmReview());
  await waitFor(() => expect(result.current.offline).toBe(true));
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  expect(result.current.view).toEqual(view);
  mockApi.farmReview.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  await act(() => result.current.refresh());
  expect(result.current.error).toBe('Not allowed');
});

test('a Viewer, or nobody signed in, never asks', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  const { result } = await renderHook(() => useFarmReview());
  expect(result.current).toMatchObject({ allowed: false, view: null });
  ownerState.farm = null;
  await renderHook(() => useFarmReview());
  expect(mockApi.farmReview).not.toHaveBeenCalled();
});

test('remembers which review this phone opened', async () => {
  const { result } = await renderHook(() => useReviewSeen('f1'));
  expect(result.current[0]).toBeNull();
  await act(async () => result.current[1]('7'));
  expect(result.current[0]).toBe('7');
  const again = await renderHook(() => useReviewSeen('f1'));
  await waitFor(() => expect(again.result.current[0]).toBe('7'));
  expect((await renderHook(() => useReviewSeen(undefined))).result.current[0]).toBeNull();
});
