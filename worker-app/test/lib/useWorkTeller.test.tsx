import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { TELL_FAILED, TELL_OFFLINE, useWorkTeller, type WorkTeller } from '../../src/lib/useWorkTeller';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { assistStatus: jest.fn(), tellWork: jest.fn() } }));
const mockApi = api as unknown as { assistStatus: jest.Mock; tellWork: jest.Mock };
const read = { date: null, workerId: null, otherWorker: null, note: null, lines: [] };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.assistStatus.mockReset().mockResolvedValue({ on: true });
  mockApi.tellWork.mockReset().mockResolvedValue(read);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

async function onTeller() {
  const hook = await renderHook(() => useWorkTeller());
  await waitFor(() => expect(hook.result.current).not.toBeNull());
  return hook.result.current as WorkTeller;
}

test('on for the farm: sends the words, trimmed', async () => {
  const tell = await onTeller();
  expect(await tell('  nirai 2 ghante ')).toBe(read);
  expect(mockApi.tellWork).toHaveBeenCalledWith('gtok', ownerFarm.id, 'nirai 2 ghante');
});

test('failures become a message to show', async () => {
  const tell = await onTeller();
  mockApi.tellWork.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  expect(await tell('x')).toBe(TELL_OFFLINE);
  // Online but no answer: say so, not "no signal".
  mockApi.tellWork.mockRejectedValueOnce(new ApiError("Couldn't reach the farm server. Check your signal and try again.", 0));
  expect(await tell('x')).toBe("Couldn't reach the farm server. Check your signal and try again. Fill in the form by hand.");
  mockApi.tellWork.mockRejectedValueOnce(new ApiError('The form helper is paused until next month.', 429));
  expect(await tell('x')).toBe('The form helper is paused until next month.');
  mockApi.tellWork.mockRejectedValueOnce(new ApiError('The form helper is off for this farm.', 403));
  expect(await tell('x')).toBe('The form helper is off for this farm.');
  mockApi.tellWork.mockRejectedValueOnce(new ApiError('Internal server error', 500));
  expect(await tell('x')).toBe(TELL_FAILED);
});

test('off for the farm, or someone who can’t add work: null', async () => {
  mockApi.assistStatus.mockResolvedValueOnce({ on: false });
  const off = await renderHook(() => useWorkTeller());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalled());
  expect(off.result.current).toBeNull();
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  const viewer = await renderHook(() => useWorkTeller());
  expect(viewer.result.current).toBeNull();
  ownerState.farm = null;
  const none = await renderHook(() => useWorkTeller());
  expect(none.result.current).toBeNull();
});
