import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { currentLocation, newClientId, pickPhoto } from '../../src/lib/device';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

const picker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const location = Location as jest.Mocked<typeof Location>;

test('client ids come from expo-crypto', () => {
  expect(newClientId()).toBe('uuid-1');
});

describe('pickPhoto', () => {
  test('uses the camera when allowed', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', mimeType: 'image/png' }] } as never);
    expect(await pickPhoto()).toEqual({ uri: 'file:///a.jpg', mimeType: 'image/png' });
    expect(picker.launchCameraAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.5 });
  });

  test('falls back to the library, defaults to JPEG, handles cancel', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false } as never);
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///b' }] } as never);
    expect(await pickPhoto()).toEqual({ uri: 'file:///b', mimeType: 'image/jpeg' });
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: null } as never);
    expect(await pickPhoto()).toBeNull();
  });
});

describe('currentLocation', () => {
  test('returns rounded coordinates when allowed', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
    location.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: 25.18112345, longitude: 75.83334567 } } as never);
    expect(await currentLocation()).toEqual({ latitude: 25.181123, longitude: 75.833346 });
  });

  test('null when refused, failing or too slow', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValueOnce({ granted: false } as never);
    expect(await currentLocation()).toBeNull();
    location.requestForegroundPermissionsAsync.mockRejectedValueOnce(new Error('no GPS'));
    expect(await currentLocation()).toBeNull();
    location.requestForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true } as never);
    location.getCurrentPositionAsync.mockReturnValueOnce(new Promise(() => undefined) as never);
    expect(await currentLocation(10)).toBeNull();
  });
});
