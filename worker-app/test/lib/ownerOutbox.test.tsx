import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { listPending, ownerMark } from '../../src/lib/outbox';
import { saveOwnerEntry, sendOwnerEntries, useOwnerWaiting } from '../../src/lib/ownerOutbox';

jest.mock('../../src/lib/photoFiles', () => ({ forgetPhoto: jest.fn(async () => undefined) }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { createActivity: jest.fn(), createHarvest: jest.fn(), signPhotoUpload: jest.fn() },
  uploadPhoto: jest.fn(),
}));
const mockApi = api as unknown as Record<'createActivity' | 'createHarvest' | 'signPhotoUpload', jest.Mock>;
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
  await waitFor(() => expect(result.current).toBe(1));
  mockApi.createActivity.mockResolvedValue({});
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });
  await waitFor(() => expect(result.current).toBe(0));
  jest.useRealTimers();
});

test('no farm yet: the hook does nothing', async () => {
  const { result } = await renderHook(() => useOwnerWaiting(token, undefined));
  expect(result.current).toBe(0);
  expect(token).not.toHaveBeenCalled();
});
