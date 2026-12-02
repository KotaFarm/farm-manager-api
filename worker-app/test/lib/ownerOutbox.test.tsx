import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { listPending, ownerMark } from '../../src/lib/outbox';
import { OWNER_SEND_WAIT_MS, pendingHarvestDeletes, pendingHarvestFixes, saveOwnerEntry, sendOwnerEntries, useOwnerWaiting } from '../../src/lib/ownerOutbox';

jest.mock('../../src/lib/photoFiles', () => ({ forgetPhoto: jest.fn(async () => undefined) }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { createActivity: jest.fn(), createHarvest: jest.fn(), signPhotoUpload: jest.fn(), deleteHarvest: jest.fn(), updateHarvest: jest.fn() },
  uploadPhoto: jest.fn(),
}));
const mockApi = api as unknown as Record<'createActivity' | 'createHarvest' | 'signPhotoUpload' | 'deleteHarvest' | 'updateHarvest', jest.Mock>;
const token = jest.fn(async () => 'gtok');
const work = (clientId: string) => ({ kind: 'activity' as const, payload: { activityDate: '2026-12-01', clientId, lines: [] }, photos: [] });

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  token.mockReset().mockResolvedValue('gtok');
});

test('sent straight away when there is signal, to the owner farm', async () => {
  mockApi.createActivity.mockResolvedValue({});
  expect(await saveOwnerEntry(token, 'f1', work('a'))).toBeNull();
  expect(mockApi.createActivity).toHaveBeenCalledWith('gtok', work('a').payload, 'f1');
  expect(await listPending()).toEqual([]);
});

test('no signal: kept on the phone (one clientId, so a later send never duplicates) and counted as waiting', async () => {
  mockApi.createActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  expect(await saveOwnerEntry(token, 'f1', work('a'))).toBeNull();
  const waiting = await listPending(ownerMark('f1'));
  expect(waiting).toMatchObject([{ payload: { clientId: 'a' }, farmId: 'f1', by: 'owner:f1' }]);
  expect(await sendOwnerEntries(token, 'f1')).toBe(1);
  mockApi.createActivity.mockResolvedValue({});
  expect(await sendOwnerEntries(token, 'f1')).toBe(0);
  expect(mockApi.createActivity.mock.calls.every((c) => c[1].clientId === 'a')).toBe(true);
});

test('a refusal comes back as the message and is dropped so the form can be fixed', async () => {
  mockApi.createHarvest.mockRejectedValue(new ApiError('Unknown crop', 400));
  const harvest = { kind: 'harvest' as const, payload: { harvestDate: '2026-12-01', clientId: 'h', cropId: '9', weightKg: 1 }, photos: [], label: '1 kg' };
  expect(await saveOwnerEntry(token, 'f1', harvest)).toBe('Unknown crop');
  expect(await listPending()).toEqual([]);
});

test('no signal to refresh the sign-in: entries wait; nothing waiting means no call at all', async () => {
  expect(await sendOwnerEntries(token, 'f1')).toBe(0);
  expect(token).not.toHaveBeenCalled();
  mockApi.createActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  await saveOwnerEntry(token, 'f1', work('a'));
  token.mockRejectedValueOnce(new Error('offline'));
  expect(await sendOwnerEntries(token, 'f1')).toBe(1);
});

test('the Today screen hook sends waiting entries and keeps trying every 20 s', async () => {
  jest.useFakeTimers();
  mockApi.createActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  await saveOwnerEntry(token, 'f1', work('a'));
  const { result } = await renderHook(() => useOwnerWaiting(token, 'f1'));
  await waitFor(() => expect(result.current.waiting).toBe(1));
  mockApi.createActivity.mockResolvedValue({});
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });
  await waitFor(() => expect(result.current.waiting).toBe(0));
  jest.useRealTimers();
});

test('no farm yet: the hook does nothing', async () => {
  const { result } = await renderHook(() => useOwnerWaiting(token, undefined));
  expect(result.current).toMatchObject({ waiting: 0, refused: 0, reason: null });
  expect(token).not.toHaveBeenCalled();
});

test('slow signal: the form closes after a short wait and the entry keeps sending', async () => {
  jest.useFakeTimers();
  let answer: (v: unknown) => void = () => undefined;
  mockApi.createActivity.mockReturnValue(new Promise((r) => (answer = r)));
  const saving = saveOwnerEntry(token, 'f1', work('a'));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(OWNER_SEND_WAIT_MS);
  });
  expect(await saving).toBeNull();
  expect(await listPending()).toHaveLength(1);
  answer({});
  jest.useRealTimers();
  await waitFor(async () => expect(await listPending()).toEqual([]));
});

test('a refusal after the form closed shows on Today with its reason and can be removed', async () => {
  mockApi.createActivity.mockRejectedValue(new ApiError('Unknown field', 400));
  await enqueueStuck();
  const { result } = await renderHook(() => useOwnerWaiting(token, 'f1'));
  await waitFor(() => expect(result.current).toMatchObject({ waiting: 0, refused: 1, reason: 'Unknown field' }));
  await act(async () => {
    await result.current.dropRefused();
  });
  expect(result.current.refused).toBe(0);
  expect(await listPending()).toEqual([]);
});

async function enqueueStuck() {
  const { enqueue } = jest.requireActual('../../src/lib/outbox');
  await enqueue({ ...work('s'), by: ownerMark('f1'), farmId: 'f1', queuedAt: '2026-12-01T00:00:00Z' });
}

test('an owner deleting a harvest: saved on the phone, hidden, sent to the farm', async () => {
  mockApi.deleteHarvest.mockRejectedValue(new ApiError('No internet connection', 0));
  const del = { kind: 'delete-harvest' as const, id: '5', payload: { clientId: 'd' }, photos: [] };
  expect(await saveOwnerEntry(token, 'f1', del)).toBeNull();
  expect(await pendingHarvestDeletes('f1')).toEqual(new Set(['5']));
  expect(await pendingHarvestDeletes('f2')).toEqual(new Set());
  mockApi.deleteHarvest.mockResolvedValue({ deleted: true });
  expect(await sendOwnerEntries(token, 'f1')).toBe(0);
  expect(mockApi.deleteHarvest).toHaveBeenLastCalledWith('gtok', 'f1', '5');
});

test('an owner fixing a harvest: saved on the phone, later fixes win, sent to the farm', async () => {
  mockApi.updateHarvest.mockRejectedValue(new ApiError('No internet connection', 0));
  const fix = (clientId: string, change: object) => ({ kind: 'fix-harvest' as const, id: '5', payload: { clientId, ...change }, photos: [] });
  expect(await saveOwnerEntry(token, 'f1', fix('a', { weightKg: 4, notes: 'x' }))).toBeNull();
  expect(await saveOwnerEntry(token, 'f1', fix('b', { weightKg: 6 }))).toBeNull();
  await saveOwnerEntry(token, 'f1', { kind: 'delete-harvest' as const, id: '8', payload: { clientId: 'd' }, photos: [] });
  expect(await pendingHarvestFixes('f1')).toEqual(new Map([['5', { weightKg: 6, notes: 'x' }]]));
  expect(await pendingHarvestFixes('f2')).toEqual(new Map());
  mockApi.updateHarvest.mockResolvedValue({});
  mockApi.deleteHarvest.mockResolvedValue({ deleted: true });
  expect(await sendOwnerEntries(token, 'f1')).toBe(0);
  expect(mockApi.updateHarvest).toHaveBeenLastCalledWith('gtok', '5', { weightKg: 6 }, 'f1');
});
