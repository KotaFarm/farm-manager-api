import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useAssistOn } from '../../src/lib/useAssistOn';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { assistStatus: jest.fn() } }));
const mockApi = api as unknown as { assistStatus: jest.Mock };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.assistStatus.mockReset().mockResolvedValue({ on: true });
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('on when the farm has the form help on', async () => {
  const hook = await renderHook(() => useAssistOn());
  await waitFor(() => expect(hook.result.current).toBe(true));
  expect(mockApi.assistStatus).toHaveBeenCalledWith('gtok', ownerFarm.id);
});

test('off for the farm, or no signal to ask: off (the last answer is kept)', async () => {
  mockApi.assistStatus.mockResolvedValueOnce({ on: false });
  const off = await renderHook(() => useAssistOn());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalled());
  expect(off.result.current).toBe(false);
  mockApi.assistStatus.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const offline = await renderHook(() => useAssistOn());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalledTimes(2));
  expect(offline.result.current).toBe(false);
});

test('a late answer after leaving the screen is ignored', async () => {
  let answer!: (v: unknown) => void;
  mockApi.assistStatus.mockReturnValueOnce(new Promise((r) => (answer = r)));
  const hook = await renderHook(() => useAssistOn());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalled());
  await hook.unmount();
  await act(async () => answer({ on: true }));
});

test('people who can’t add work or harvests, and no farm: never asks', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  const viewer = await renderHook(() => useAssistOn());
  expect(viewer.result.current).toBe(false);
  ownerState.farm = null;
  const none = await renderHook(() => useAssistOn());
  expect(none.result.current).toBe(false);
  expect(mockApi.assistStatus).not.toHaveBeenCalled();
});
