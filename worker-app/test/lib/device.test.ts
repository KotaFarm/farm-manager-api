import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import {
  CAMERA_VIDEO_QUALITY, GALLERY_VIDEO_PRESET, LAST_KNOWN_MAX_AGE_MS, PHOTO_MAX_SIDE, PHOTO_QUALITY, GALLERY_MAX, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS,
  READ_WIDTH, VOICE_MAX_SECONDS, currentLocation, keepVoice, newClientId, photoForReading, pickFromGallery, pickMedia, pickPhoto, recordVideo, shrinkPhoto, videoType,
} from '../../src/lib/device';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
const mockManip = { resize: jest.fn(), renderAsync: jest.fn() };
const mockSave = jest.fn();
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: jest.fn(() => mockManip) },
  SaveFormat: { JPEG: 'jpeg' },
}));
const mockKeep = jest.fn(async (uri: string, name: string, ext?: string) => `kept:${name}${ext ? `.${ext}` : ''}:${uri}`);
const mockRead = jest.fn(async (_uri: string) => ({ size: 3 }) as unknown as Blob);
const mockBytes = jest.fn(async (_uri: string) => 1000);
const mockForget = jest.fn(async (_uri: string) => undefined);
jest.mock('../../src/lib/photoFiles', () => ({
  keepPhoto: (uri: string, name: string, ext?: string) => mockKeep(uri, name, ext),
  readPhoto: (uri: string) => mockRead(uri),
  fileBytes: (uri: string) => mockBytes(uri),
  forgetPhoto: (uri: string) => mockForget(uri),
}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));

const picker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const location = Location as jest.Mocked<typeof Location>;

test('client ids come from expo-crypto', () => {
  expect(newClientId()).toBe('uuid-1');
});

describe('pickPhoto', () => {
  beforeEach(() => {
    mockManip.resize.mockReset();
    mockManip.renderAsync.mockReset().mockResolvedValue({ saveAsync: mockSave });
    mockSave.mockReset().mockResolvedValue({ uri: 'file:///cache/small.jpg' });
    mockKeep.mockClear();
  });

  test('uses the camera when allowed, shrinks a big photo to a JPEG and keeps it safe', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.png', mimeType: 'image/png', width: 4000, height: 3000 }] } as never);
    expect(await pickPhoto()).toEqual({
      uri: 'kept:uuid-1:file:///cache/small.jpg',
      mimeType: 'image/jpeg',
      takenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/),
      // The full-size original is kept for Google Drive, with its own type.
      original: 'kept:uuid-1-full:file:///a.png',
      originalType: 'image/png',
    });
    expect(picker.launchCameraAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1, exif: true });
    expect(mockManip.resize).toHaveBeenCalledWith({ width: PHOTO_MAX_SIDE });
    expect(mockSave).toHaveBeenCalledWith({ compress: PHOTO_QUALITY, format: 'jpeg' });
  });

  test('tall photos are shrunk by height; small ones are only re-saved', async () => {
    expect(await shrinkPhoto('file:///t.jpg', 3000, 4000)).toBe('file:///cache/small.jpg');
    expect(mockManip.resize).toHaveBeenCalledWith({ height: PHOTO_MAX_SIDE });
    mockManip.resize.mockClear();
    expect(await shrinkPhoto('file:///s.jpg', 800, 600)).toBe('file:///cache/small.jpg');
    expect(mockManip.resize).not.toHaveBeenCalled();
  });

  test('if shrinking fails, the original is kept and sent', async () => {
    mockManip.renderAsync.mockRejectedValue(new Error('no memory'));
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.png', mimeType: 'image/png', width: 10, height: 10 }] } as never);
    expect(await pickPhoto()).toEqual({ uri: 'kept:uuid-1:file:///a.png', mimeType: 'image/png', takenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/) });
  });

  test('falls back to the library, defaults to JPEG, handles cancel', async () => {
    mockManip.renderAsync.mockRejectedValue(new Error('x'));
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false } as never);
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///b', width: 1, height: 1 }] } as never);
    expect(await pickPhoto()).toEqual({ uri: 'kept:uuid-1:file:///b', mimeType: 'image/jpeg' });
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: null } as never);
    expect(await pickPhoto()).toBeNull();
  });

  test('gallery: several photos at once, each shrunk and kept, in the order picked; cancel gives none', async () => {
    const assets = Array.from({ length: GALLERY_MAX + 2 }, (_, i) => ({ uri: `file:///g${i}.jpg`, width: 100, height: 100 }));
    mockSave.mockImplementation(async () => ({ uri: `file:///cache/s${mockSave.mock.calls.length}.jpg` }));
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets } as never);
    const got = await pickFromGallery();
    expect(picker.launchImageLibraryAsync).toHaveBeenLastCalledWith({
      mediaTypes: ['images'], quality: 1, exif: true, allowsMultipleSelection: true, selectionLimit: GALLERY_MAX, orderedSelection: true,
    });
    expect(got).toHaveLength(GALLERY_MAX);
    expect(got[0]).toEqual({ uri: 'kept:uuid-1:file:///cache/s1.jpg', mimeType: 'image/jpeg', original: 'kept:uuid-1-full:file:///g0.jpg', originalType: 'image/jpeg' });
    expect(got[1].uri).toBe('kept:uuid-1:file:///cache/s2.jpg');
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: null } as never);
    expect(await pickFromGallery()).toEqual([]);
  });
});

describe('videos', () => {
  const TAKEN = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/);
  beforeEach(() => {
    mockManip.renderAsync.mockReset().mockResolvedValue({ saveAsync: mockSave });
    mockSave.mockReset().mockResolvedValue({ uri: 'file:///cache/small.jpg' });
    mockBytes.mockReset().mockResolvedValue(1000);
    mockForget.mockClear();
    location.requestForegroundPermissionsAsync.mockReset().mockResolvedValue({ granted: false } as never);
  });

  test('knows the video types the API takes, by type or file name', () => {
    expect(videoType({ mimeType: 'video/quicktime', uri: 'x' })).toBe('video/quicktime');
    expect(videoType({ mimeType: 'video/x-matroska', fileName: 'a.MKV', uri: 'x' })).toBeNull();
    expect(videoType({ fileName: 'clip.MOV', uri: 'x' })).toBe('video/quicktime');
    expect(videoType({ uri: 'file:///a.m4v' })).toBe('video/mp4');
    expect(videoType({ uri: 'blob:abc' })).toBeNull();
  });

  test('gallery: photos and videos together; a video is kept as it is and is its own original (for Drive)', async () => {
    picker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        { uri: 'file:///p.jpg', width: 10, height: 10, type: 'image' },
        { uri: 'file:///v.mp4', type: 'video', mimeType: 'video/mp4', duration: 12_000, fileSize: 4_000_000, width: 640, height: 480 },
        { uri: 'file:///long.mp4', type: 'video', mimeType: 'video/mp4', duration: (VIDEO_MAX_SECONDS + 5) * 1000, width: 1, height: 1 },
        { uri: 'file:///big.mp4', type: 'video', mimeType: 'video/mp4', fileSize: VIDEO_MAX_BYTES + 1, width: 1, height: 1 },
        { uri: 'file:///odd.mkv', type: 'video', mimeType: 'video/x-matroska', width: 1, height: 1 },
      ],
    } as never);
    const got = await pickMedia();
    expect(picker.launchImageLibraryAsync).toHaveBeenLastCalledWith(expect.objectContaining({ mediaTypes: ['images', 'videos'], videoExportPreset: GALLERY_VIDEO_PRESET, allowsMultipleSelection: true }));
    expect(got.skipped).toBe(3);
    expect(got.picked).toHaveLength(2);
    expect(got.picked[1]).toEqual({ uri: 'kept:uuid-1.mp4:file:///v.mp4', mimeType: 'video/mp4', original: 'kept:uuid-1.mp4:file:///v.mp4', originalType: 'video/mp4' });
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: null } as never);
    expect(await pickMedia()).toEqual({ picked: [], skipped: 0 });
  });

  test('a video whose size the picker did not say is measured once kept; too big is deleted and left out', async () => {
    mockBytes.mockResolvedValueOnce(VIDEO_MAX_BYTES + 10);
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///v.mov', type: 'video', width: 1, height: 1 }] } as never);
    expect(await pickMedia()).toEqual({ picked: [], skipped: 1 });
    expect(mockForget).toHaveBeenCalledWith('kept:uuid-1.mov:file:///v.mov');
  });

  test('record: the camera in video mode, capped in length; dated now', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///r.mov', type: 'video', mimeType: 'video/quicktime', duration: 9000, width: 1, height: 1 }] } as never);
    expect(await recordVideo()).toEqual({ picked: [{ uri: 'kept:uuid-1.mov:file:///r.mov', mimeType: 'video/quicktime', takenAt: TAKEN, original: 'kept:uuid-1.mov:file:///r.mov', originalType: 'video/quicktime' }], skipped: 0 });
    expect(picker.launchCameraAsync).toHaveBeenLastCalledWith({ mediaTypes: ['videos'], videoMaxDuration: VIDEO_MAX_SECONDS, videoQuality: CAMERA_VIDEO_QUALITY });
    picker.launchCameraAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///r.mp4', type: 'video', mimeType: 'video/mp4', fileSize: VIDEO_MAX_BYTES * 2, width: 1, height: 1 }] } as never);
    expect(await recordVideo()).toEqual({ picked: [], skipped: 1 });
    picker.launchCameraAsync.mockResolvedValueOnce({ canceled: true, assets: null } as never);
    expect(await recordVideo()).toEqual({ picked: [], skipped: 0 });
  });

  test('record: nothing without camera access', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false } as never);
    picker.launchCameraAsync.mockClear();
    expect(await recordVideo()).toEqual({ picked: [], skipped: 0 });
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  });
});

describe('when and where a photo was taken', () => {
  beforeEach(() => {
    mockManip.renderAsync.mockReset().mockResolvedValue({ saveAsync: mockSave });
    mockSave.mockReset().mockResolvedValue({ uri: 'file:///cache/small.jpg' });
    location.requestForegroundPermissionsAsync.mockReset().mockResolvedValue({ granted: true } as never);
    location.getLastKnownPositionAsync.mockReset().mockResolvedValue({ coords: { latitude: 25.1234567, longitude: 75.7654321 } } as never);
  });

  test('a camera photo keeps the date and place written in it, without asking for the location', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    const exif = { DateTimeOriginal: '2026:12:01 09:14:22', OffsetTimeOriginal: '+05:30', GPSLatitude: 25.18, GPSLatitudeRef: 'N', GPSLongitude: 75.83, GPSLongitudeRef: 'E' };
    picker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', width: 10, height: 10, exif }] } as never);
    expect(await pickPhoto()).toMatchObject({ takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.18, longitude: 75.83 });
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  test('a camera photo with no place in it gets where the phone is', async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', width: 10, height: 10, exif: { DateTimeOriginal: '2026:12:01 09:14:22', OffsetTime: '+05:30' } }] } as never);
    expect(await pickPhoto()).toMatchObject({ takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.123457, longitude: 75.765432 });
  });

  test('a gallery photo keeps its own date; with none (web) the file date; never the phone location', async () => {
    const assets = [
      { uri: 'file:///g1.jpg', width: 10, height: 10, exif: { '{Exif}': { DateTimeOriginal: '2026:11:20 07:00:00', OffsetTimeOriginal: '+05:30' }, '{GPS}': { Latitude: 25.18, LatitudeRef: 'N', Longitude: 75.83, LongitudeRef: 'E' } } },
      { uri: 'blob:g2', width: 10, height: 10, exif: null, file: { lastModified: Date.parse('2026-11-21T01:30:00Z') } },
      { uri: 'file:///g3.jpg', width: 10, height: 10 },
    ];
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets } as never);
    const [a, b, c] = await pickFromGallery();
    expect(a).toMatchObject({ takenAt: '2026-11-20T07:00:00+05:30', latitude: 25.18, longitude: 75.83 });
    expect(new Date(b.takenAt as string).toISOString()).toBe('2026-11-21T01:30:00.000Z');
    expect(b.latitude).toBeUndefined();
    expect(c).toMatchObject({ uri: 'kept:uuid-1:file:///cache/small.jpg', mimeType: 'image/jpeg' });
    expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });
});

describe('currentLocation', () => {
  beforeEach(() => location.getLastKnownPositionAsync.mockResolvedValue(null));

  test('returns rounded coordinates when allowed', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
    location.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: 25.18112345, longitude: 75.83334567 } } as never);
    expect(await currentLocation()).toEqual({ latitude: 25.181123, longitude: 75.833346 });
    expect(location.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 3 });
  });

  test("uses the phone's recent fix without waiting for a new one", async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
    location.getCurrentPositionAsync.mockClear();
    location.getLastKnownPositionAsync.mockResolvedValueOnce({ coords: { latitude: 25.1, longitude: 75.8 } } as never);
    expect(await currentLocation()).toEqual({ latitude: 25.1, longitude: 75.8 });
    expect(location.getLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: LAST_KNOWN_MAX_AGE_MS });
    expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  test('asks for a new fix when the recent one is unavailable', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
    location.getLastKnownPositionAsync.mockRejectedValueOnce(new Error('not on web'));
    location.getCurrentPositionAsync.mockResolvedValueOnce({ coords: { latitude: 1, longitude: 2 } } as never);
    expect(await currentLocation()).toEqual({ latitude: 1, longitude: 2 });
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

describe('photoForReading', () => {
  beforeEach(() => {
    mockManip.resize.mockReset().mockReturnValue(mockManip);
    mockManip.renderAsync.mockReset().mockResolvedValue({ saveAsync: mockSave });
    mockSave.mockReset();
  });

  test('a 1024 px JPEG as base64', async () => {
    mockSave.mockResolvedValue({ uri: 'file:///r.jpg', base64: 'QUJD' });
    expect(await photoForReading('file:///p.jpg')).toBe('QUJD');
    expect(mockManip.resize).toHaveBeenCalledWith({ width: READ_WIDTH });
    expect(mockSave).toHaveBeenCalledWith({ compress: PHOTO_QUALITY, format: 'jpeg', base64: true });
  });

  test('a photo kept in the browser (idb:) is read through a blob: link, freed afterwards', async () => {
    // Before: the manipulator was given "idb:…", which no browser can load, so the web app always said "Couldn't read the photo".
    const { ImageManipulator } = jest.requireMock('expo-image-manipulator') as { ImageManipulator: { manipulate: jest.Mock } };
    const create = jest.fn(() => 'blob:https://app/1');
    const revoke = jest.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    mockSave.mockResolvedValue({ uri: 'file:///r.jpg', base64: 'QUJD' });
    expect(await photoForReading('idb:photo-1')).toBe('QUJD');
    expect(mockRead).toHaveBeenCalledWith('idb:photo-1');
    expect(ImageManipulator.manipulate).toHaveBeenLastCalledWith('blob:https://app/1');
    expect(revoke).toHaveBeenCalledWith('blob:https://app/1');
    // Gone from the browser: null, nothing to free.
    mockRead.mockRejectedValueOnce(new Error('Photo is gone'));
    revoke.mockClear();
    expect(await photoForReading('idb:photo-2')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
  });

  test('null when there is no base64 or it fails', async () => {
    mockSave.mockResolvedValue({ uri: 'file:///r.jpg' });
    expect(await photoForReading('file:///p.jpg')).toBeNull();
    mockManip.renderAsync.mockRejectedValue(new Error('gone'));
    expect(await photoForReading('file:///p.jpg')).toBeNull();
  });
});

describe('keepVoice', () => {
  test('a phone recording is kept as an .m4a, its own original; a browser WebM one as .weba; 30 s at most', async () => {
    expect(VOICE_MAX_SECONDS).toBe(30);
    expect(await keepVoice('file:///cache/rec.m4a')).toEqual({
      uri: 'kept:uuid-1.m4a:file:///cache/rec.m4a',
      mimeType: 'audio/mp4',
      takenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      original: 'kept:uuid-1.m4a:file:///cache/rec.m4a',
      originalType: 'audio/mp4',
    });
    expect(await keepVoice('blob:x', 'audio/webm;codecs=opus')).toMatchObject({ uri: 'kept:uuid-1.weba:blob:x', mimeType: 'audio/webm' });
  });
});
