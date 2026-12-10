import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useWorkLog } from '../../src/lib/useWorkLog';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { workLog: jest.fn() } }));
const mockLog = api.workLog as jest.Mock;
const entry = (id: string, date: string) => ({ id, activityDate: date, description: null, clientId: null, enteredByLabel: 'Ramesh', photos: [], lines: [], labourHours: 2 });

beforeEach(async () => {
  await AsyncStorage.clear();
  mockLog.mockReset();
  ownerState.farm = ownerFarm;
  ownerState.token.mockReset().mockResolvedValue('gtok');
});

test('loads the newest entries; "Show earlier" adds the next page once', async () => {
  mockLog.mockResolvedValueOnce({ data: [entry('3', '2026-12-09'), entry('2', '2026-12-09')], nextCursor: 'c1' });
  const { result } = await renderHook(() => useWorkLog());
  await waitFor(() => expect(result.current.entries).toHaveLength(2));
  expect(mockLog).toHaveBeenCalledWith('gtok', 'f1');
  expect(result.current.more).toBe(true);

  // Entry 2 shows on both pages (one was saved in between): it is listed once.
  mockLog.mockResolvedValueOnce({ data: [entry('2', '2026-12-09'), entry('1', '2026-12-08')], nextCursor: null });
  await act(() => result.current.showEarlier());
  expect(mockLog).toHaveBeenLastCalledWith('gtok', 'f1', 'c1');
  expect(result.current.entries?.map((e) => e.id)).toEqual(['3', '2', '1']);
  expect(result.current.more).toBe(false);
  expect(result.current.loadingMore).toBe(false);
  await act(() => result.current.showEarlier());
  expect(mockLog).toHaveBeenCalledTimes(2);
});

test('no signal: calm offline state; a refusal is an error; an earlier page that fails says so', async () => {
  mockLog.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const a = await renderHook(() => useWorkLog());
  await waitFor(() => expect(a.result.current.offline).toBe(true));
  expect(a.result.current.error).toBeNull();
  expect(a.result.current.entries).toBeNull();
  await a.unmount();

  mockLog.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const b = await renderHook(() => useWorkLog());
  await waitFor(() => expect(b.result.current.error).toBe('Not allowed'));
  await b.unmount();

  mockLog.mockResolvedValueOnce({ data: [entry('1', '2026-12-08')], nextCursor: 'c1' });
  const c = await renderHook(() => useWorkLog());
  await waitFor(() => expect(c.result.current.entries).toHaveLength(1));
  mockLog.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  await act(() => c.result.current.showEarlier());
  expect(c.result.current.error).toBe('No signal: try again later');
  mockLog.mockRejectedValueOnce(new ApiError('Bad cursor', 400));
  await act(() => c.result.current.showEarlier());
  expect(c.result.current.error).toBe('Bad cursor');
});

test('without Field access nothing is asked', async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  const { result } = await renderHook(() => useWorkLog());
  await act(() => result.current.refresh());
  await act(() => result.current.showEarlier());
  expect(mockLog).not.toHaveBeenCalled();
  expect(result.current.entries).toBeNull();
  expect(result.current.allowed).toBe(false);
});
