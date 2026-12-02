import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { pendingHarvestDeletes, pendingHarvestFixes, saveOwnerEntry } from '../../src/lib/ownerOutbox';
import { KEYS } from '../../src/lib/storage';
import { useHarvests, withFix } from '../../src/lib/useHarvests';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ newClientId: () => 'client-9' }));
jest.mock('../../src/lib/ownerOutbox', () => ({ saveOwnerEntry: jest.fn(), pendingHarvestDeletes: jest.fn(), pendingHarvestFixes: jest.fn() }));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), periodStart: (p: string) => (p === 'all' ? undefined : '2026-11-01') }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { harvestReport: jest.fn(), recentHarvests: jest.fn(), crops: jest.fn(), createHarvest: jest.fn(), deleteHarvest: jest.fn() },
}));
const mockApi = api as unknown as Record<'harvestReport' | 'recentHarvests' | 'crops' | 'createHarvest' | 'deleteHarvest', jest.Mock>;
const mockSave = saveOwnerEntry as jest.Mock;
const mockPendingDeletes = pendingHarvestDeletes as jest.Mock;
const mockPendingFixes = pendingHarvestFixes as jest.Mock;

const report = { groupBy: 'crop', totals: { weightKg: 3, count: 1 }, groups: [] };
const crops = [{ id: '17', name: 'Okra', localName: 'भिंडी' }];
const draft = { date: '2026-11-29', cropId: '17', kg: 2, grade: null, note: '', photos: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockSave.mockReset().mockResolvedValue(null);
  mockPendingDeletes.mockReset().mockResolvedValue(new Set());
  mockPendingFixes.mockReset().mockResolvedValue(new Map());
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
  mockApi.harvestReport.mockResolvedValue(report);
  mockApi.recentHarvests.mockResolvedValue([]);
  mockApi.crops.mockResolvedValue(crops);
});

test('loads the totals, recent harvests and crops for the owner farm', async () => {
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.crops).toEqual(crops));
  expect(result.current.report).toEqual(report);
  expect(result.current.recent).toEqual([]);
  expect(mockApi.harvestReport).toHaveBeenCalledWith('gtok', 'f1', 'crop', '2026-11-01');
  expect(mockApi.recentHarvests).toHaveBeenCalledWith('gtok', 30, 'f1');
});

test('skips the totals for people who may not see the Field', async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.crops).toEqual(crops));
  expect(result.current.report).toBeNull();
  expect(mockApi.harvestReport).not.toHaveBeenCalled();
});

test('all time asks without a start date', async () => {
  const { result } = await renderHook(() => useHarvests('all', false));
  expect(mockApi.harvestReport).not.toHaveBeenCalled();
  await act(() => result.current.refresh());
  expect(mockApi.harvestReport).toHaveBeenCalledWith('gtok', 'f1', 'crop', undefined);
});

test('does nothing while signed out; shows load errors', async () => {
  ownerState.farm = null;
  await renderHook(() => useHarvests());
  expect(mockApi.crops).not.toHaveBeenCalled();
  ownerState.farm = ownerFarm;
  mockApi.crops.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
  expect(result.current.offline).toBe(false);
});

test('adds a harvest with its photos through the phone outbox (works with no signal)', async () => {
  const { result } = await renderHook(() => useHarvests('month', false));
  const photos = [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }];
  expect(await result.current.add({ ...draft, grade: 'LOW', note: 'x', photos })).toBeNull();
  expect(mockSave).toHaveBeenCalledWith(ownerState.token, 'f1', {
    kind: 'harvest',
    payload: { harvestDate: '2026-11-29', clientId: 'client-9', cropId: '17', weightKg: 2, quality: 'LOW', notes: 'x' },
    photos,
    label: '2 kg',
  });
  mockSave.mockResolvedValueOnce('Unknown crop');
  expect(await result.current.add(draft)).toBe('Unknown crop');
});

test('deletes a harvest through the phone outbox: gone from the list at once', async () => {
  await AsyncStorage.setItem(`${KEYS.reads}.harvests.f1`, JSON.stringify([{ id: '5' }, { id: '7' }]));
  const { result } = await renderHook(() => useHarvests('month', false));
  await waitFor(() => expect(result.current.recent).toHaveLength(2));
  await act(async () => {
    expect(await result.current.remove('5')).toBeNull();
  });
  expect(mockSave).toHaveBeenLastCalledWith(ownerState.token, 'f1', {
    kind: 'delete-harvest', id: '5', payload: { clientId: 'client-9' }, photos: [],
  });
  expect(result.current.recent).toEqual([{ id: '7' }]);
  mockSave.mockResolvedValueOnce('Not allowed');
  await act(async () => {
    expect(await result.current.remove('7')).toBe('Not allowed');
  });
  expect(result.current.recent).toEqual([{ id: '7' }]);
});

test('a delete waiting for signal stays hidden when the list reloads', async () => {
  mockPendingDeletes.mockResolvedValue(new Set(['5']));
  mockApi.recentHarvests.mockResolvedValue([{ id: '5' }, { id: '7' }]);
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.recent).toEqual([{ id: '7' }]));
  expect(mockPendingDeletes).toHaveBeenCalledWith('f1');
});

test('fixes a harvest through the phone outbox: shown changed at once (new crop named from the list)', async () => {
  const okra = { id: '5', crop: { id: '1', name: 'Old', localName: null }, weightKg: 3 };
  mockApi.recentHarvests.mockResolvedValue([okra, { id: '7' }]);
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.recent).toHaveLength(2));
  await act(async () => {
    expect(await result.current.fix('5', { weightKg: 4, cropId: '17' })).toBeNull();
  });
  expect(mockSave).toHaveBeenLastCalledWith(ownerState.token, 'f1', {
    kind: 'fix-harvest', id: '5', payload: { clientId: 'client-9', weightKg: 4, cropId: '17' }, photos: [],
  });
  expect(result.current.recent?.[0]).toEqual({ id: '5', weightKg: 4, crop: { id: '17', name: 'Okra', localName: 'भिंडी' } });
  mockSave.mockResolvedValueOnce('Unknown crop');
  await act(async () => {
    expect(await result.current.fix('7', { notes: 'x' })).toBe('Unknown crop');
  });
  expect(result.current.recent?.[1]).toEqual({ id: '7' });
});

test('a fix waiting for signal still shows when the list reloads', async () => {
  mockPendingFixes.mockResolvedValue(new Map([['5', { weightKg: 9 }]]));
  mockApi.recentHarvests.mockResolvedValue([{ id: '5', weightKg: 3 }, { id: '7', weightKg: 1 }]);
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.recent).toEqual([{ id: '5', weightKg: 9 }, { id: '7', weightKg: 1 }]));
});

test('nothing to fix before the list loaded', async () => {
  const early = await renderHook(() => useHarvests('month', false));
  await act(async () => {
    expect(await early.result.current.fix('5', { weightKg: 2 })).toBeNull();
  });
  expect(early.result.current.recent).toBeNull();
});

test('withFix keeps the crop when the new one is unknown', () => {
  const h = { id: '5', crop: { id: '1', name: 'Old', localName: null } } as never;
  expect(withFix(h, { cropId: '99' }, [])).toEqual(h);
  expect(withFix(h, { cropId: '99' }, null)).toEqual(h);
});

test('nothing to delete from before the list loaded', async () => {
  const { result } = await renderHook(() => useHarvests('month', false));
  await act(async () => {
    expect(await result.current.remove('5')).toBeNull();
  });
  expect(result.current.recent).toBeNull();
});

test('no signal: shows the totals, harvests and crops saved last time', async () => {
  const first = await renderHook(() => useHarvests());
  await waitFor(() => expect(first.result.current.crops).toEqual(crops));
  await first.unmount();

  mockApi.crops.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useHarvests());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  expect(result.current.crops).toEqual(crops);
  expect(result.current.report).toEqual(report);
  expect(result.current.recent).toEqual([]);
});
