import { renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { useToday } from '../../src/lib/useToday';
import { todayWork } from '../../src/lib/todayWork';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-12-15' }));
jest.mock('../../src/lib/api', () => ({
  api: { harvestReport: jest.fn(), labourReport: jest.fn(), workers: jest.fn() },
}));
const mockApi = api as unknown as { harvestReport: jest.Mock; labourReport: jest.Mock; workers: jest.Mock };

const month = { harvest: { groupBy: 'crop', totals: { weightKg: 42, count: 3 }, groups: [] }, labour: { groupBy: 'worker', totals: { labourHours: 18.5, lineCount: 4, entryCount: 3 }, groups: [] } };
const dayLabour = {
  groupBy: 'worker',
  totals: { labourHours: 9, lineCount: 2, entryCount: 2 },
  groups: [
    { key: 'by:w2', label: 'Sita', labourHours: 3, lineCount: 1, entryCount: 1 },
    { key: 'by:w1', label: 'Ramesh', labourHours: 6, lineCount: 1, entryCount: 1 },
  ],
};
const dayHarvest = { groupBy: 'worker', totals: { weightKg: 4.5, count: 1 }, groups: [{ key: 'by:w1', label: 'Ramesh', weightKg: 4.5, count: 1 }] };
const workers = [
  { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false },
  { id: 'w2', name: 'Sita', active: true, lastLoginAt: null, locked: false },
  { id: 'w3', name: 'Mohan', active: true, lastLoginAt: null, locked: false },
  { id: 'w4', name: 'Old', active: false, lastLoginAt: null, locked: false },
];
const day = {
  date: '2026-12-15',
  hours: 9,
  kg: 4.5,
  people: [
    { key: 'by:w1', name: 'Ramesh', hours: 6, kg: 4.5 },
    { key: 'by:w2', name: 'Sita', hours: 3, kg: 0 },
  ],
  missing: ['Mohan'],
};

beforeEach(async () => {
  mockApi.harvestReport.mockReset().mockImplementation(async (_t, _f, groupBy) => (groupBy === 'crop' ? month.harvest : dayHarvest));
  mockApi.labourReport.mockReset().mockImplementation(async (_t, _f, _g, from) => (from === '2026-12-15' ? dayLabour : month.labour));
  mockApi.workers.mockReset().mockResolvedValue(workers);
  ownerState.farm = ownerFarm;
  await AsyncStorage.clear();
});

test('asks for the month, today by person and the workers together, and saves them on the phone', async () => {
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ harvestKg: 42, hours: 18.5, day }));
  expect(mockApi.harvestReport).toHaveBeenCalledWith('gtok', 'f1', 'crop', expect.stringMatching(/-01$/));
  expect(mockApi.labourReport).toHaveBeenCalledWith('gtok', 'f1', 'worker', '2026-12-15');
  expect(mockApi.harvestReport).toHaveBeenCalledWith('gtok', 'f1', 'worker', '2026-12-15');
  expect(mockApi.workers).toHaveBeenCalledWith('gtok', 'f1');
  expect(JSON.parse((await AsyncStorage.getItem(`${KEYS.today}.f1`)) as string)).toEqual({ harvestKg: 42, hours: 18.5, day });
});

test('without Team read: nobody is listed as missing, and the worker list is not asked for', async () => {
  ownerState.farm = { ...managerFarm, permissions: ['field:read'] };
  const { result } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current?.day?.missing).toEqual([]));
  expect(mockApi.workers).not.toHaveBeenCalled();
});

test('no signal: shows the saved copy, but not yesterday\'s "today"', async () => {
  mockApi.labourReport.mockRejectedValue(new Error('offline'));
  await AsyncStorage.setItem(`${KEYS.today}.f1`, JSON.stringify({ harvestKg: 7, hours: 2, day: { ...day, date: '2026-11-30' } }));
  const { result, unmount } = await renderHook(() => useToday());
  await waitFor(() => expect(result.current).toEqual({ harvestKg: 7, hours: 2 }));
  await unmount();
  await AsyncStorage.setItem(`${KEYS.today}.f1`, JSON.stringify({ harvestKg: 7, hours: 2, day }));
  const again = await renderHook(() => useToday());
  await waitFor(() => expect(again.result.current).toEqual({ harvestKg: 7, hours: 2, day }));
});

test('without the reports permission: nothing, and no requests', async () => {
  ownerState.farm = { ...managerFarm, permissions: ['sales:read'] };
  const { result } = await renderHook(() => useToday());
  expect(result.current).toBeNull();
  expect(mockApi.harvestReport).not.toHaveBeenCalled();
});

test('todayWork: ties sort by kg, then name', () => {
  const t = todayWork(
    '2026-12-15',
    { groupBy: 'worker', totals: { labourHours: 2, lineCount: 2, entryCount: 2 }, groups: [
      { key: 'by:a', label: 'Bina', labourHours: 1, lineCount: 1, entryCount: 1 },
      { key: 'by:b', label: 'Asha', labourHours: 1, lineCount: 1, entryCount: 1 },
      { key: 'by:c', label: 'Chand', labourHours: 1, lineCount: 1, entryCount: 1 },
    ] },
    { groupBy: 'worker', totals: { weightKg: 2, count: 1 }, groups: [{ key: 'by:c', label: 'Chand', weightKg: 2, count: 1 }] },
    null,
  );
  expect(t.people.map((p) => p.name)).toEqual(['Chand', 'Asha', 'Bina']);
  expect(t.missing).toEqual([]);
});
