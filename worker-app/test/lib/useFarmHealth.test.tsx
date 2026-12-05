import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useFarmHealth, weekLabel } from '../../src/lib/useFarmHealth';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { farmHealth: jest.fn() } }));
const mockApi = api as unknown as { farmHealth: jest.Mock };

const view = { report: null, weeks: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.farmHealth.mockReset().mockResolvedValue(view);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('labels a week Monday to Sunday', () => {
  expect(weekLabel('2026-11-30')).toBe('30 Nov – 6 Dec');
});

test('loads the latest report, or a chosen week', async () => {
  const { result, rerender } = await renderHook((p: { week: string | null }) => useFarmHealth(p.week), { initialProps: { week: null } });
  await waitFor(() => expect(result.current.view).toEqual(view));
  expect(mockApi.farmHealth).toHaveBeenCalledWith('gtok', 'f1', undefined);
  await rerender({ week: '2026-11-23' });
  await waitFor(() => expect(mockApi.farmHealth).toHaveBeenCalledWith('gtok', 'f1', '2026-11-23'));
});

test('no signal: offline, then a good retry clears it', async () => {
  mockApi.farmHealth.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useFarmHealth(null));
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  expect(result.current.view).toEqual(view);
});

test('a refused read is an error to show', async () => {
  mockApi.farmHealth.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => useFarmHealth(null));
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => useFarmHealth(null));
  expect(mockApi.farmHealth).not.toHaveBeenCalled();
});
