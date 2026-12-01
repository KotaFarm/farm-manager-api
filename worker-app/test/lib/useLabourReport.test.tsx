import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { formatHours, useLabourReport } from '../../src/lib/useLabourReport';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), periodStart: (p: string) => (p === 'all' ? undefined : '2026-11-01') }));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { labourReport: jest.fn() } }));
const mockApi = api as unknown as { labourReport: jest.Mock };

const report = { groupBy: 'worker', totals: { labourHours: 3, lineCount: 1, entryCount: 1 }, groups: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.labourReport.mockReset().mockResolvedValue(report);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('formats hours', () => {
  expect(formatHours(8)).toBe('8 h');
  expect(formatHours(4.25)).toBe('4.3 h');
});

test('loads the report for the owner farm and period', async () => {
  const { result } = await renderHook(() => useLabourReport('worker', 'month'));
  await waitFor(() => expect(result.current.report).toEqual(report));
  expect(mockApi.labourReport).toHaveBeenCalledWith('gtok', 'f1', 'worker', '2026-11-01');
});

test('reports a load error, and clears it on a good retry', async () => {
  mockApi.labourReport.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useLabourReport('zone', 'all'));
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  expect(mockApi.labourReport).toHaveBeenCalledWith('gtok', 'f1', 'zone', undefined);
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  expect(result.current.report).toEqual(report);
});

test('a refused read is an error to show', async () => {
  mockApi.labourReport.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => useLabourReport('zone', 'all'));
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
  expect(result.current.offline).toBe(false);
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => useLabourReport('worker', 'month'));
  expect(mockApi.labourReport).not.toHaveBeenCalled();
});

test('no signal: shows the report saved last time for that split and period', async () => {
  const first = await renderHook(() => useLabourReport('worker', 'month'));
  await waitFor(() => expect(first.result.current.report).toEqual(report));
  await first.unmount();

  mockApi.labourReport.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useLabourReport('worker', 'month'));
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.report).toEqual(report);
});
