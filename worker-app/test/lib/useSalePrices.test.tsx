import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useSalePrices } from '../../src/lib/useSalePrices';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { salePrices: jest.fn() } }));
const mockApi = api as unknown as { salePrices: jest.Mock };

const view = { since: '2026-02', years: [2026], crops: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.salePrices.mockReset().mockResolvedValue(view);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('loads every crop’s prices once for anyone who sees sales', async () => {
  const { result } = await renderHook(() => useSalePrices());
  await waitFor(() => expect(result.current.view).toEqual(view));
  expect(result.current.allowed).toBe(true);
  expect(mockApi.salePrices).toHaveBeenCalledWith('gtok', 'f1');
});

test('no signal: offline, then a good retry clears it; a refused read is an error', async () => {
  mockApi.salePrices.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useSalePrices());
  await waitFor(() => expect(result.current.offline).toBe(true));
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  mockApi.salePrices.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  await act(() => result.current.refresh());
  expect(result.current.error).toBe('Not allowed');
});

test('an Admin, or nobody signed in, never asks', async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  const { result } = await renderHook(() => useSalePrices());
  expect(result.current).toMatchObject({ allowed: false, view: null });
  ownerState.farm = null;
  await renderHook(() => useSalePrices());
  expect(mockApi.salePrices).not.toHaveBeenCalled();
});
