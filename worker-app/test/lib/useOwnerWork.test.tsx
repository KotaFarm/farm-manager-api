import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { saveOwnerEntry } from '../../src/lib/ownerOutbox';
import { useOwnerWork } from '../../src/lib/useOwnerWork';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ newClientId: () => 'client-9' }));
jest.mock('../../src/lib/ownerOutbox', () => ({ saveOwnerEntry: jest.fn() }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { activityTypes: jest.fn(), zones: jest.fn(), workers: jest.fn(), createActivity: jest.fn() },
}));
const mockApi = api as unknown as Record<'activityTypes' | 'zones' | 'workers' | 'createActivity', jest.Mock>;
const mockSave = saveOwnerEntry as jest.Mock;

const types = [{ id: '2', name: 'Weeding', localName: null, icon: 'weeding' }];
const zones = [{ id: '7', name: 'Okra Field', crop: null }];
const ramesh = { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false };
const mohan = { id: 'w3', name: 'Mohan', active: false, lastLoginAt: null, locked: false };
const lines = [{ activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3 }];

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockSave.mockReset().mockResolvedValue(null);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
  mockApi.activityTypes.mockResolvedValue(types);
  mockApi.zones.mockResolvedValue(zones);
  mockApi.workers.mockResolvedValue([ramesh, mohan]);
  mockApi.createActivity.mockResolvedValue({});
});

test('loads the work types, fields and active workers for the owner farm', async () => {
  const { result } = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(result.current.catalog).toEqual({ activityTypes: types, zones }));
  expect(result.current.workers).toEqual([ramesh]);
  expect(mockApi.zones).toHaveBeenCalledWith('gtok', 'f1');
  expect(mockApi.workers).toHaveBeenCalledWith('gtok', 'f1');
});

test('signed out: nothing is loaded; offline is calm, a refusal is an error', async () => {
  ownerState.farm = null;
  await renderHook(() => useOwnerWork());
  expect(mockApi.zones).not.toHaveBeenCalled();

  ownerState.farm = ownerFarm;
  mockApi.zones.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const a = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(a.result.current.offline).toBe(true));
  expect(a.result.current.error).toBeNull();
  await a.unmount();

  mockApi.zones.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const b = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(b.result.current.error).toBe('Not allowed'));
});

test('saves the entry for a worker, with photos, through the phone outbox, and remembers it for "Same as yesterday"', async () => {
  const { result } = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(result.current.catalog).not.toBeNull());
  const photo = { uri: 'file:///p.jpg', mimeType: 'image/jpeg' };
  expect(await act(() => result.current.add({ lines, note: ' Rows 1-4 ', photos: [photo], label: 'Weeding · Okra Field' }, '2026-11-28', 'w1'))).toBeNull();
  expect(mockSave).toHaveBeenCalledWith(ownerState.token, 'f1', {
    kind: 'activity',
    payload: { activityDate: '2026-11-28', clientId: 'client-9', lines, description: 'Rows 1-4', workerId: 'w1' },
    photos: [photo],
    label: 'Weeding · Okra Field',
  });
  expect(result.current.last).toEqual({ date: '2026-11-28', lines });
});

test('a note of their own: no worker, nothing remembered; a refusal comes back as a message', async () => {
  const { result } = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(result.current.catalog).not.toBeNull());
  expect(await act(() => result.current.add({ lines: [], note: 'Rain', photos: [] }, '2026-11-29', null))).toBeNull();
  expect(mockSave.mock.calls[0][2]).toEqual({ kind: 'activity', payload: { activityDate: '2026-11-29', clientId: 'client-9', lines: [], description: 'Rain' }, photos: [] });
  expect(result.current.last).toBeNull();
  mockSave.mockResolvedValueOnce('Unknown worker');
  expect(await act(() => result.current.add({ lines, note: '', photos: [] }, '2026-11-29', 'zz'))).toBe('Unknown worker');
  expect(result.current.last).toBeNull();
});

test('a temporary hire ("Other") goes by name, with no worker id', async () => {
  const { result } = await renderHook(() => useOwnerWork());
  await waitFor(() => expect(result.current.catalog).not.toBeNull());
  await act(() => result.current.add({ lines, note: '', photos: [] }, '2026-11-29', { otherWorker: 'Day labourers' }));
  expect(mockSave.mock.calls[0][2].payload).toEqual(expect.objectContaining({ otherWorker: 'Day labourers' }));
  expect(mockSave.mock.calls[0][2].payload.workerId).toBeUndefined();
});
