import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { areaText, parseArea, splitNames, useFarmSetup } from '../../src/lib/useFarmSetup';
import { save } from '../../src/lib/storage';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: {
    farmProfile: jest.fn(),
    updateFarmProfile: jest.fn(),
    allZones: jest.fn(),
    addZone: jest.fn(),
    updateZone: jest.fn(),
    fillZoneHindi: jest.fn(),
    allActivityTypes: jest.fn(),
    addActivityType: jest.fn(),
    updateActivityType: jest.fn(),
    allAssets: jest.fn(),
    addAsset: jest.fn(),
    updateAsset: jest.fn(),
  },
}));
type Fn =
  | 'farmProfile' | 'updateFarmProfile' | 'allZones' | 'addZone' | 'updateZone' | 'fillZoneHindi' | 'allActivityTypes' | 'addActivityType' | 'updateActivityType'
  | 'allAssets' | 'addAsset' | 'updateAsset';
const mockApi = api as unknown as Record<Fn, jest.Mock>;

const profile = { id: 'f1', name: 'Kovana', slug: 'kovana', timezone: 'Asia/Kolkata', area: 4, areaUnit: 'acre' };
const orchard = { id: '3', name: 'Orchard', crop: null, active: true, area: 1 };
const tubewell = { id: '7', kind: 'tubewell', name: 'Tubewell 1', active: true };
const weeding = { id: '4', name: 'Weeding', localName: 'निराई', icon: 'weeding', active: true };

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockReset());
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
  mockApi.farmProfile.mockResolvedValue(profile);
  mockApi.allZones.mockResolvedValue([orchard]);
  mockApi.allActivityTypes.mockResolvedValue([weeding]);
  mockApi.allAssets.mockResolvedValue([tubewell]);
});

test('loads the profile, fields and work types together', async () => {
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.profile).toEqual(profile));
  expect(result.current.zones).toEqual([orchard]);
  expect(result.current.types).toEqual([weeding]);
  expect(result.current.assets).toEqual([tubewell]);
  expect(mockApi.allZones).toHaveBeenCalledWith('gtok', 'f1');
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  const { result } = await renderHook(() => useFarmSetup());
  expect(mockApi.farmProfile).not.toHaveBeenCalled();
  expect(result.current.profile).toBeNull();
  expect(result.current.zones).toBeNull();
  expect(result.current.types).toBeNull();
  expect(result.current.assets).toBeNull();
});

test('no signal is "offline", not an error; a refused read is an error', async () => {
  mockApi.farmProfile.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  mockApi.farmProfile.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  await act(() => result.current.refresh());
  expect(result.current.error).toBe('Not allowed');
  expect(result.current.offline).toBe(false);
});

test('every change goes to the API, then reloads; a refusal comes back as a message', async () => {
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.profile).toEqual(profile));
  const calls: [() => Promise<string | null>, Fn, unknown[]][] = [
    [() => result.current.saveProfile({ area: 5 }), 'updateFarmProfile', ['gtok', 'f1', { area: 5 }]],
    [() => result.current.addZone({ name: 'Beds' }), 'addZone', ['gtok', 'f1', { name: 'Beds' }]],
    [() => result.current.updateZone('3', { area: 2 }), 'updateZone', ['gtok', 'f1', '3', { area: 2 }]],
    [() => result.current.addType({ name: 'Mulching' }), 'addActivityType', ['gtok', 'f1', { name: 'Mulching' }]],
    [() => result.current.updateType('4', { active: false }), 'updateActivityType', ['gtok', 'f1', '4', { active: false }]],
    [() => result.current.addAsset({ kind: 'pond', name: 'Pond' }), 'addAsset', ['gtok', 'f1', { kind: 'pond', name: 'Pond' }]],
    [() => result.current.updateAsset('7', { working: false }), 'updateAsset', ['gtok', 'f1', '7', { working: false }]],
  ];
  for (const [run, fn, args] of calls) {
    let message: string | null = 'x';
    await act(async () => {
      message = await run();
    });
    expect(message).toBeNull();
    expect(mockApi[fn]).toHaveBeenCalledWith(...args);
  }
  expect(mockApi.farmProfile).toHaveBeenCalledTimes(8);
  mockApi.addZone.mockRejectedValueOnce(new ApiError('A zone with this name already exists', 409));
  let message: string | null = null;
  await act(async () => {
    message = await result.current.addZone({ name: 'Orchard' });
  });
  expect(message).toBe('A zone with this name already exists');
});

test('fills in Hindi zone names through the API, then reloads', async () => {
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.profile).toEqual(profile));
  mockApi.fillZoneHindi.mockResolvedValue([]);
  await act(async () => {
    expect(await result.current.fillZoneHindi()).toBeNull();
  });
  expect(mockApi.fillZoneHindi).toHaveBeenCalledWith('gtok', 'f1');
});

test('a change that saved is not shown as failed when the reload fails', async () => {
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.profile).toEqual(profile));
  mockApi.allZones.mockRejectedValue(new ApiError('No internet connection', 0));
  await act(async () => {
    expect(await result.current.addZone({ name: 'Beds' })).toBeNull();
  });
  await waitFor(() => expect(result.current.offline).toBe(true));
});

test('a saved copy from an older app version has no infrastructure yet', async () => {
  mockApi.allAssets.mockReturnValueOnce(new Promise(() => undefined));
  await save('farmwork.read.setup.f1', { profile, zones: [orchard], types: [weeding] });
  const { result } = await renderHook(() => useFarmSetup());
  await waitFor(() => expect(result.current.zones).toEqual([orchard]));
  expect(result.current.assets).toBeNull();
});

test('area words and parsing', () => {
  expect(areaText(null, 'acre')).toBe('');
  expect(areaText(1, 'acre')).toBe('1 acre');
  expect(areaText(2.5, null)).toBe('2.5 acres');
  expect(areaText(3, 'hectare')).toBe('3 hectares');
  expect(parseArea('  ')).toBeNull();
  expect(parseArea('2,5')).toBe(2.5);
  expect(parseArea('abc')).toBeUndefined();
  expect(parseArea('-1')).toBeUndefined();
});

test('splits typed names, one per line or comma', () => {
  expect(splitNames(' Okra\nTomato, okra\n\n Orchard ')).toEqual(['Okra', 'Tomato', 'Orchard']);
  expect(splitNames('')).toEqual([]);
});
