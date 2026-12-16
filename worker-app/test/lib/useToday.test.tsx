import { act, renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { useToday } from '../../src/lib/useToday';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-12-15' }));
jest.mock('../../src/lib/api', () => {
  const actual = jest.requireActual('../../src/lib/api');
  return { ApiError: actual.ApiError, api: { today: jest.fn() } };
});
const mockApi = api as unknown as { today: jest.Mock };

const people = [
  { key: 'by:w1', name: 'Ramesh', hours: 6, kg: 4.5 },
  { key: 'by:w2', name: 'Sita', hours: 3, kg: 0 },
];
const tasks = { data: [], assignees: [] };
const photo = { id: 'work:1', kind: 'work', url: 'u', caption: null, date: '2026-12-15', takenAt: null, by: 'Ramesh', title: 'Weeding', where: null, note: null, entryId: '1' };
const plantings = { unlogged: [{ crop: { id: '8', name: 'Ridge Gourd', localName: null }, lastHarvest: '2026-12-04' }], check: [] };
const updates = [{ id: 'sale:1', kind: 'sale', date: '2026-12-15', at: '2026-12-15T10:00:00Z', title: 'Okra, walk-in', by: 'Gagan', amountInr: 200, photo: null, entryId: '1', photoKind: null }];
const answer = { date: '2026-12-15', month: { harvestKg: 42, hours: 18.5 }, day: { hours: 9, kg: 4.5, people }, tasks, photos: [photo], plantings, updates };
const day = { date: '2026-12-15', hours: 9, kg: 4.5, people };
const fresh = { harvestKg: 42, hours: 18.5, day, tasks, photos: [photo], plantings, updates };

beforeEach(async () => {
  mockApi.today.mockReset().mockResolvedValue(answer);
  ownerState.farm = ownerFarm;
  await AsyncStorage.clear();
});

test('an API from before planting checks and latest updates: none', async () => {
  const { plantings: _p, updates: _u, ...older } = answer;
  mockApi.today.mockResolvedValue(older);
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ ...fresh, plantings: null, updates: [] }));
});

test('asks for Today in one request and saves it on the phone', async () => {
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual(fresh));
  expect(mockApi.today).toHaveBeenCalledTimes(1);
  expect(mockApi.today).toHaveBeenCalledWith('gtok', 'f1');
  expect(JSON.parse((await AsyncStorage.getItem(`${KEYS.today}.f1`)) as string)).toEqual(fresh);
});

test('no signal: shows the saved copy, but not yesterday\'s "today", and tries again', async () => {
  jest.useFakeTimers();
  try {
    mockApi.today.mockRejectedValue(new ApiError('No internet connection', 0));
    await AsyncStorage.setItem(`${KEYS.today}.f1`, JSON.stringify({ harvestKg: 7, hours: 2, day: { ...day, date: '2026-11-30' } }));
    const { result, unmount } = await renderHook(() => useToday());
    await waitFor(() => expect(result.current).toEqual({ harvestKg: 7, hours: 2 }));
    mockApi.today.mockResolvedValue(answer);
    await act(async () => {
      jest.advanceTimersByTime(21_000);
    });
    await waitFor(() => expect(result.current).toEqual(fresh));
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('a refusal keeps the saved copy and does not retry', async () => {
  mockApi.today.mockRejectedValue(new ApiError('Your role can’t do this.', 403));
  await AsyncStorage.setItem(`${KEYS.today}.f1`, JSON.stringify({ harvestKg: 7, hours: null, day }));
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ harvestKg: 7, hours: null, day }));
  expect(mockApi.today).toHaveBeenCalledTimes(1);
});

test('an Admin (no field access): nothing, and no requests', async () => {
  ownerState.farm = { ...managerFarm, role: 'office' };
  const { result } = await renderHook(() => useToday());
  expect(result.current).toBeNull();
  expect(mockApi.today).not.toHaveBeenCalled();
});
