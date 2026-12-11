import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { ApiError, api } from '../../../src/lib/api';
import { recordsStore, resetStores } from '../../../src/lib/records/store';
import { RETRY_MS, useRecords } from '../../../src/lib/records/useRecords';
import { managerFarm, ownerFarm, ownerState } from '../../mocks/owner';
import { setPreviewing } from '../../../src/lib/preview';
import { base, sale } from './fixtures';

jest.mock('../../../src/lib/owner', () => require('../../mocks/owner'));
jest.mock('../../../src/lib/device', () => ({ newClientId: () => 'new-client-id' }));
jest.mock('../../../src/lib/outbox', () => ({ uploadPhotos: jest.fn(async () => []), photosSaved: jest.fn(async () => undefined) }));
jest.mock('../../../src/lib/driveOriginals', () => ({ sendOriginals: jest.fn(async () => 0) }));
jest.mock('../../../src/lib/api', () => ({
  ...jest.requireActual('../../../src/lib/api'),
  api: { records: jest.fn(), createSale: jest.fn(), updateSale: jest.fn() },
}));
const mockApi = api as unknown as Record<'records' | 'createSale' | 'updateSale', jest.Mock>;

let appStateHandler: ((s: string) => void) | null = null;
const remove = jest.fn();

beforeEach(() => {
  resetStores();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.records.mockResolvedValue({ at: new Date().toISOString(), ...base() });
  ownerState.farm = managerFarm;
  ownerState.token.mockReset().mockResolvedValue('gtok');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    appStateHandler = h as (s: string) => void;
    return { remove } as never;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('signed out: does nothing', async () => {
  ownerState.farm = null;
  const { result } = await renderHook(() => useRecords());
  expect(result.current.can).toEqual({ sales: false, plantings: false, fixEntries: false, trees: false, expenses: false });
  expect(mockApi.records).not.toHaveBeenCalled();
});

test('an Admin (office) has no sales or field records: nothing is fetched', async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  await renderHook(() => useRecords());
  expect(mockApi.records).not.toHaveBeenCalled();
});

test('shows the copy, fetches, and hands out actions; managers can edit', async () => {
  const { result, unmount } = await renderHook(() => useRecords());
  await waitFor(() => expect(result.current.data.sales).toHaveLength(1));
  expect(result.current).toMatchObject({ ready: true, can: { sales: true, plantings: true, fixEntries: true, trees: true }, waiting: 0 });
  expect(result.current.newClientId()).toBe('new-client-id');

  mockApi.createSale.mockResolvedValue(sale({ id: '60', clientId: 'c1' }));
  await act(() => result.current.change({ type: 'create', kind: 'sale', clientId: 'c1', body: { amountInr: 5, saleDate: '2026-12-01' } }));
  await waitFor(() => expect(mockApi.createSale).toHaveBeenCalled());
  await waitFor(() => expect(result.current.waiting).toBe(0));
  expect(result.current.data.sales.find((s) => s.id === '60')).toBeTruthy();

  await act(() => result.current.refresh());
  expect(mockApi.records).toHaveBeenCalledTimes(2);

  await act(async () => appStateHandler?.('background'));
  await act(async () => appStateHandler?.('active'));
  await waitFor(() => expect(mockApi.records).toHaveBeenCalledTimes(2));
  await unmount();
  expect(remove).toHaveBeenCalled();
});

test('edit rights follow the role (a list saved by an older app is ignored)', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer', permissions: ['reports', 'work'] as never };
  const { result } = await renderHook(() => useRecords());
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.can).toEqual({ sales: false, plantings: false, fixEntries: false, trees: false, expenses: false });
});

test('no signal: keeps trying with growing waits; a refused change can be thrown away', async () => {
  jest.useFakeTimers();
  mockApi.updateSale.mockRejectedValue(new ApiError('No internet connection', 0));
  const store = recordsStore('f1');
  await store.load();
  await store.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'x' } }, 'G');
  const { result } = await renderHook(() => useRecords());
  await act(async () => {
    await jest.advanceTimersByTimeAsync(50);
  });
  expect(result.current.online).toBe(false);
  const calls = mockApi.updateSale.mock.calls.length;
  await act(async () => {
    await jest.advanceTimersByTimeAsync(RETRY_MS[0] + 10);
  });
  expect(mockApi.updateSale.mock.calls.length).toBe(calls + 1);
  for (const ms of [RETRY_MS[1], RETRY_MS[2], RETRY_MS[3], RETRY_MS[3]]) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms + 10);
    });
  }
  expect(mockApi.updateSale.mock.calls.length).toBeGreaterThan(calls + 2);
  // Signal back.
  mockApi.updateSale.mockResolvedValue(sale({ notes: 'x' }));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(RETRY_MS[3] + 10);
  });
  expect(result.current.waiting).toBe(0);

  mockApi.updateSale.mockRejectedValue(new ApiError('Unknown crop', 400));
  await act(() => result.current.change({ type: 'update', kind: 'sale', id: '5', body: { cropId: '99' } }));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(50);
  });
  const key = result.current.ops[0].key;
  expect(result.current.ops[0].stuck).toBe(true);
  await act(() => result.current.discard(key));
  expect(result.current.ops).toEqual([]);
});

test('"View as" preview: waiting changes are not retried over and over', async () => {
  jest.useFakeTimers();
  mockApi.updateSale.mockRejectedValue(new ApiError('No internet connection', 0));
  const store = recordsStore('f1');
  await store.load();
  await store.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'x' } }, 'G');
  setPreviewing(true);
  try {
    await renderHook(() => useRecords());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(RETRY_MS[3] * 3);
    });
    expect(mockApi.updateSale).not.toHaveBeenCalled();
  } finally {
    setPreviewing(false);
  }
});
