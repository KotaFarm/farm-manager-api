import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useUsage } from '../../src/lib/useUsage';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { usageSummary: jest.fn() } }));
const mockApi = api as unknown as { usageSummary: jest.Mock };

const summary = { days: 30, since: '2026-11-04T00:00:00Z', people: [], events: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.usageSummary.mockReset().mockResolvedValue(summary);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test("loads the farm's app use", async () => {
  const { result } = await renderHook(() => useUsage());
  await waitFor(() => expect(result.current.summary).toEqual(summary));
  expect(mockApi.usageSummary).toHaveBeenCalledWith('gtok', 'f1');
});

test('no signal: offline, then a good retry clears it', async () => {
  mockApi.usageSummary.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useUsage());
  await waitFor(() => expect(result.current.offline).toBe(true));
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  expect(result.current.error).toBeNull();
});

test('a refused read is an error to show', async () => {
  mockApi.usageSummary.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => useUsage());
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => useUsage());
  expect(mockApi.usageSummary).not.toHaveBeenCalled();
});
