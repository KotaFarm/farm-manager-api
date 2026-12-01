import { renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { useToday } from '../../src/lib/useToday';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  api: { harvestReport: jest.fn(), labourReport: jest.fn() },
}));
const mockApi = api as unknown as { harvestReport: jest.Mock; labourReport: jest.Mock };

const harvest = { groupBy: 'crop', totals: { weightKg: 42, count: 3 }, groups: [] };
const labour = { groupBy: 'worker', totals: { labourHours: 18.5, lineCount: 4, entryCount: 3 }, groups: [] };

beforeEach(async () => {
  mockApi.harvestReport.mockReset().mockResolvedValue(harvest);
  mockApi.labourReport.mockReset().mockResolvedValue(labour);
  ownerState.farm = ownerFarm;
  await AsyncStorage.clear();
});

test('asks for harvest and hours together, and saves them on the phone', async () => {
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ harvestKg: 42, hours: 18.5 }));
  expect(mockApi.harvestReport).toHaveBeenCalledWith('gtok', 'f1', 'crop', expect.stringMatching(/-01$/));
  expect(mockApi.labourReport).toHaveBeenCalledWith('gtok', 'f1', 'worker', expect.stringMatching(/-01$/));
  expect(JSON.parse((await AsyncStorage.getItem(`${KEYS.today}.f1`)) as string)).toEqual({ harvestKg: 42, hours: 18.5 });
});

test('no signal: shows the saved copy', async () => {
  await AsyncStorage.setItem(`${KEYS.today}.f1`, JSON.stringify({ harvestKg: 7, hours: 2 }));
  mockApi.labourReport.mockRejectedValue(new Error('offline'));
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ harvestKg: 7, hours: 2 }));
});

test('without the reports permission: nothing, and no requests', async () => {
  ownerState.farm = { ...managerFarm, permissions: ['sales:read'] };
  const { result } = await renderHook(() => useToday());
  expect(result.current).toBeNull();
  expect(mockApi.harvestReport).not.toHaveBeenCalled();
});
