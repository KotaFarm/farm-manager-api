import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { byLayer, growthLine, plantedLine, plantedZones, useZonePlants } from '../../src/lib/useZonePlants';
import type { ZonePlant } from '../../src/lib/types';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { zonePlants: jest.fn() } }));
const mockList = api.zonePlants as jest.Mock;

const zone = { id: '19', name: 'Miyawaki Forest', description: 'Dense native forest' };
export const plant = (over: Partial<ZonePlant> = {}): ZonePlant => ({
  id: '1', zoneId: '19', zone, name: 'Khair', localName: 'खैर', englishName: 'Cutch tree', scientificName: 'Senegalia catechu',
  count: 42, layer: 'tree', heightM: 10, growth: 'medium', uses: 'Kattha, fodder', about: 'Thorny tree.', plantedOn: '2026-10-25', source: 'RJP nursery',
  ...over,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  mockList.mockReset();
  ownerState.farm = ownerFarm;
});

describe('useZonePlants', () => {
  test('reads the plants once signed in', async () => {
    mockList.mockResolvedValue([plant()]);
    const { result } = await renderHook(() => useZonePlants());
    await waitFor(() => expect(result.current.plants).toHaveLength(1));
    expect(mockList).toHaveBeenCalledWith('gtok', 'f1');
    expect(result.current.offline).toBe(false);
  });

  test('no signal: offline, and a refusal is not offline', async () => {
    mockList.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    const { result } = await renderHook(() => useZonePlants());
    await waitFor(() => expect(result.current.offline).toBe(true));
    mockList.mockRejectedValueOnce(new ApiError('Your role can’t do this.', 403));
    await act(async () => result.current.refresh());
    expect(result.current.offline).toBe(false);
    expect(result.current.plants).toBeNull();
  });

  test('nobody signed in: nothing is asked', async () => {
    ownerState.farm = null;
    const { result } = await renderHook(() => useZonePlants());
    expect(result.current.plants).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe('planted zones', () => {
  test('totals per zone, earliest planting day', () => {
    const other = { id: '3', name: 'Food forest', description: null };
    const zones = plantedZones([
      plant(),
      plant({ id: '2', name: 'Ber', count: null, plantedOn: '2026-10-20' }),
      plant({ id: '3', name: 'Arjun', plantedOn: '2026-10-30' }),
      plant({ id: '4', name: 'Pisangan', plantedOn: null }),
      plant({ id: '5', zoneId: '3', zone: other, count: 1, plantedOn: null }),
    ]);
    expect(zones).toEqual([
      { ...zone, kinds: 4, saplings: 126, plantedOn: '2026-10-20' },
      { ...other, kinds: 1, saplings: 1, plantedOn: null },
    ]);
    expect(plantedLine({ kinds: 33, saplings: 1416 })).toBe('33 kinds · 1,416 saplings');
    expect(plantedLine({ kinds: 1, saplings: 0 })).toBe('1 kind');
  });

  test('layers tallest first, not identified last; growth in words', () => {
    const groups = byLayer([plant({ id: 'a', layer: 'shrub' }), plant({ id: 'b', layer: null }), plant({ id: 'c', layer: 'canopy' }), plant({ id: 'd', layer: 'odd' })]);
    expect(groups.map((g) => [g.label, g.plants.map((p) => p.id)])).toEqual([
      ['Tall trees (top layer)', ['c']],
      ['Shrubs', ['a']],
      ['Not identified yet', ['b', 'd']],
    ]);
    expect(growthLine(plant())).toBe('Grows to about 10 m · Medium growing');
    expect(growthLine(plant({ heightM: null, growth: 'odd' }))).toBeNull();
    expect(growthLine(plant({ heightM: null, growth: null }))).toBeNull();
  });
});
