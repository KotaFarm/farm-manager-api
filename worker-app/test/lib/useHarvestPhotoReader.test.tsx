import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { photoForReading } from '../../src/lib/device';
import { READ_FAILED, READ_OFFLINE, useHarvestPhotoReader, type HarvestPhotoReader } from '../../src/lib/useHarvestPhotoReader';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ photoForReading: jest.fn() }));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { assistStatus: jest.fn(), readHarvestPhoto: jest.fn() } }));
const mockApi = api as unknown as { assistStatus: jest.Mock; readHarvestPhoto: jest.Mock };
const mockShrink = photoForReading as jest.Mock;
const photo = { uri: 'file:///s.jpg', mimeType: 'image/jpeg' };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.assistStatus.mockReset().mockResolvedValue({ on: true });
  mockApi.readHarvestPhoto.mockReset().mockResolvedValue({ kg: 4, cropId: '17' });
  mockShrink.mockReset().mockResolvedValue('QUJD');
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

async function onReader() {
  const hook = await renderHook(() => useHarvestPhotoReader());
  await waitFor(() => expect(hook.result.current).not.toBeNull());
  return hook.result.current as HarvestPhotoReader;
}

test('on for the farm: reads a shrunk copy of the photo', async () => {
  const read = await onReader();
  expect(mockApi.assistStatus).toHaveBeenCalledWith('gtok', ownerFarm.id);
  expect(await read(photo)).toEqual({ kg: 4, cropId: '17' });
  expect(mockShrink).toHaveBeenCalledWith('file:///s.jpg');
  expect(mockApi.readHarvestPhoto).toHaveBeenCalledWith('gtok', ownerFarm.id, 'QUJD', 'image/jpeg');
});

test('failures become a message to show', async () => {
  const read = await onReader();
  mockShrink.mockResolvedValueOnce(null);
  expect(await read(photo)).toBe(READ_FAILED);
  mockApi.readHarvestPhoto.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  expect(await read(photo)).toBe(READ_OFFLINE);
  mockApi.readHarvestPhoto.mockRejectedValueOnce(new ApiError("Couldn't reach the farm server. Check your signal and try again.", 0));
  expect(await read(photo)).toBe("Couldn't reach the farm server. Check your signal and try again. Fill in the form by hand.");
  mockApi.readHarvestPhoto.mockRejectedValueOnce(new ApiError('Reading photos is paused until next month.', 429));
  expect(await read(photo)).toBe('Reading photos is paused until next month.');
  mockApi.readHarvestPhoto.mockRejectedValueOnce(new ApiError('Reading photos is off for this farm.', 403));
  expect(await read(photo)).toBe('Reading photos is off for this farm.');
  mockApi.readHarvestPhoto.mockRejectedValueOnce(new ApiError('Internal server error', 500));
  expect(await read(photo)).toBe(READ_FAILED);
});

test('off for the farm, or no signal to ask: null (the last answer is kept)', async () => {
  mockApi.assistStatus.mockResolvedValueOnce({ on: false });
  const off = await renderHook(() => useHarvestPhotoReader());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalled());
  expect(off.result.current).toBeNull();
  mockApi.assistStatus.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const offline = await renderHook(() => useHarvestPhotoReader());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalledTimes(2));
  expect(offline.result.current).toBeNull();
});

test('a late answer after leaving the screen is ignored', async () => {
  let answer!: (v: unknown) => void;
  mockApi.assistStatus.mockReturnValueOnce(new Promise((r) => (answer = r)));
  const hook = await renderHook(() => useHarvestPhotoReader());
  await waitFor(() => expect(mockApi.assistStatus).toHaveBeenCalled());
  await hook.unmount();
  await act(async () => answer({ on: true }));
});

test('people who can’t add harvests, and no farm: never asks', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  const viewer = await renderHook(() => useHarvestPhotoReader());
  expect(viewer.result.current).toBeNull();
  ownerState.farm = null;
  const none = await renderHook(() => useHarvestPhotoReader());
  expect(none.result.current).toBeNull();
  expect(mockApi.assistStatus).not.toHaveBeenCalled();
});
