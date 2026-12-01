import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { uploadPhotos } from '../../src/lib/outbox';
import { useHarvests } from '../../src/lib/useHarvests';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ newClientId: () => 'client-9' }));
jest.mock('../../src/lib/outbox', () => ({ uploadPhotos: jest.fn() }));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), periodStart: (p: string) => (p === 'all' ? undefined : '2026-11-01') }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { harvestReport: jest.fn(), recentHarvests: jest.fn(), crops: jest.fn(), createHarvest: jest.fn(), deleteHarvest: jest.fn() },
}));
const mockApi = api as unknown as Record<'harvestReport' | 'recentHarvests' | 'crops' | 'createHarvest' | 'deleteHarvest', jest.Mock>;
const mockUpload = uploadPhotos as jest.Mock;

const report = { groupBy: 'crop', totals: { weightKg: 3, count: 1 }, groups: [] };
const crops = [{ id: '17', name: 'Okra', localName: 'भिंडी' }];
const draft = { date: '2026-11-29', cropId: '17', kg: 2, grade: null, note: '', photos: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockUpload.mockReset().mockResolvedValue([]);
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
  ownerState.farm = { ...ownerFarm, permissions: ['sales:write'] };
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

test('adds a harvest with its photos, straight to the server', async () => {
  mockUpload.mockResolvedValueOnce([{ url: 'https://s/1.jpg', source: 'SUPABASE' }]).mockResolvedValueOnce([]);
  const { result } = await renderHook(() => useHarvests('month', false));
  const photos = [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }];
  expect(await result.current.add({ ...draft, grade: 'LOW', note: 'x', photos })).toBeNull();
  expect(mockUpload).toHaveBeenCalledWith('gtok', photos, 'f1');
  expect(mockApi.createHarvest).toHaveBeenCalledWith(
    'gtok',
    { harvestDate: '2026-11-29', clientId: 'client-9', cropId: '17', weightKg: 2, quality: 'LOW', notes: 'x', photos: [{ url: 'https://s/1.jpg', source: 'SUPABASE' }] },
    'f1',
  );
  await result.current.add(draft);
  expect(mockApi.createHarvest.mock.calls[1][1]).not.toHaveProperty('photos');
  mockApi.createHarvest.mockRejectedValueOnce(new ApiError('Unknown crop', 400));
  expect(await result.current.add(draft)).toBe('Unknown crop');
});

test('deletes a harvest and reloads', async () => {
  const { result } = await renderHook(() => useHarvests('month', false));
  await act(async () => {
    expect(await result.current.remove('5')).toBeNull();
  });
  expect(mockApi.deleteHarvest).toHaveBeenCalledWith('gtok', 'f1', '5');
  expect(mockApi.harvestReport).toHaveBeenCalled();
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
