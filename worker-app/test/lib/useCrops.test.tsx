import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { useCrops } from '../../src/lib/useCrops';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { allCrops: jest.fn(), addCrop: jest.fn(), updateCrop: jest.fn(), removeCrop: jest.fn() },
}));
const mockApi = api as unknown as Record<'allCrops' | 'addCrop' | 'updateCrop' | 'removeCrop', jest.Mock>;

const okra = { id: '5', name: 'Okra', localName: 'भिंडी', active: true, uses: 3 };
const kiwi = { id: '6', name: 'Kiwi', localName: null, active: true, uses: 0 };

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockReset());
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
  mockApi.allCrops.mockResolvedValue([okra]);
});

test('loads every crop for the owner farm', async () => {
  const { result } = await renderHook(() => useCrops());
  await waitFor(() => expect(result.current.crops).toEqual([okra]));
  expect(result.current.error).toBeNull();
  expect(mockApi.allCrops).toHaveBeenCalledWith('gtok', 'f1');
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => useCrops());
  expect(mockApi.allCrops).not.toHaveBeenCalled();
});

test('no signal is "offline", not an error; a refused read is an error', async () => {
  mockApi.allCrops.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useCrops());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  mockApi.allCrops.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  await act(() => result.current.refresh());
  expect(result.current.error).toBe('Not allowed');
  expect(result.current.offline).toBe(false);
  await act(() => result.current.refresh());
  expect(result.current.error).toBeNull();
});

test('adds, renames and removes, reloading the list after each', async () => {
  const { result } = await renderHook(() => useCrops());
  await waitFor(() => expect(result.current.crops).toEqual([okra]));
  mockApi.allCrops.mockResolvedValue([okra, kiwi]);
  let message: string | null = 'x';
  await act(async () => {
    message = await result.current.addCrop({ name: 'Kiwi' });
  });
  expect(message).toBeNull();
  expect(mockApi.addCrop).toHaveBeenCalledWith('gtok', 'f1', { name: 'Kiwi' });
  expect(result.current.crops).toEqual([okra, kiwi]);

  await act(async () => {
    message = await result.current.updateCrop('5', { name: 'Lady Finger' });
  });
  expect(mockApi.updateCrop).toHaveBeenCalledWith('gtok', 'f1', '5', { name: 'Lady Finger' });

  mockApi.removeCrop.mockResolvedValueOnce({ removed: 'hidden' });
  let removed: unknown;
  await act(async () => {
    removed = await result.current.removeCrop('5');
  });
  expect(removed).toEqual({ error: null, removed: 'hidden' });
  expect(mockApi.removeCrop).toHaveBeenCalledWith('gtok', 'f1', '5');
});

test('a crop that saved is not shown as failed when the list reload fails', async () => {
  const { result } = await renderHook(() => useCrops());
  await waitFor(() => expect(result.current.crops).toEqual([okra]));
  mockApi.allCrops.mockRejectedValue(new ApiError('No internet connection', 0));
  await act(async () => {
    expect(await result.current.addCrop({ name: 'Kiwi' })).toBeNull();
  });
  await waitFor(() => expect(result.current.offline).toBe(true));
});

test("keeps its own copy on the phone, apart from the harvest pickers' active-only list", async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem(`${KEYS.reads}.crops.f1`, JSON.stringify([{ id: '9', name: 'Picker list' }]));
  mockApi.allCrops.mockReturnValue(new Promise(() => undefined));
  const { result } = await renderHook(() => useCrops());
  await new Promise((r) => setTimeout(r, 10));
  expect(result.current.crops).toBeNull();
});

test('a refused change comes back as its message', async () => {
  const { result } = await renderHook(() => useCrops());
  await waitFor(() => expect(result.current.crops).toEqual([okra]));
  mockApi.addCrop.mockRejectedValueOnce(new ApiError('"Okra" is already on the list', 409));
  let message: string | null = null;
  await act(async () => {
    message = await result.current.addCrop({ name: 'okra' });
  });
  expect(message).toBe('"Okra" is already on the list');
  mockApi.removeCrop.mockRejectedValueOnce(new ApiError('Crop not found', 404));
  let removed: unknown;
  await act(async () => {
    removed = await result.current.removeCrop('9');
  });
  expect(removed).toEqual({ error: 'Crop not found', removed: undefined });
});
