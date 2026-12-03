import { exifMeta, localIso } from '../../src/lib/photoMeta';

test('Android: flat tags, decimal or degree/minute/second GPS, south and west are negative', () => {
  expect(exifMeta({ DateTimeOriginal: '2026:12:01 09:14:22', OffsetTimeOriginal: '+05:30', GPSLatitude: 25.18, GPSLatitudeRef: 'N', GPSLongitude: 75.83, GPSLongitudeRef: 'E' })).toEqual({
    takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.18, longitude: 75.83,
  });
  expect(exifMeta({ GPSLatitude: '25/1,10/1,48/1', GPSLatitudeRef: 'S', GPSLongitude: [75, 30, 0], GPSLongitudeRef: 'W' })).toEqual({ latitude: -25.18, longitude: -75.5 });
  expect(exifMeta({ GPSLatitude: '12.5', GPSLongitude: '77.25' })).toEqual({ latitude: 12.5, longitude: 77.25 });
});

test('iOS: nested {Exif} and {GPS}', () => {
  expect(exifMeta({ '{Exif}': { DateTimeOriginal: '2026:12:01 09:14:22', OffsetTimeOriginal: '-04:00' }, '{GPS}': { Latitude: 40.7, LatitudeRef: 'N', Longitude: 74, LongitudeRef: 'W' } })).toEqual({
    takenAt: '2026-12-01T09:14:22-04:00', latitude: 40.7, longitude: -74,
  });
  expect(exifMeta({ '{Exif}': { DateTimeDigitized: '2026:12:01 09:14:22', OffsetTime: '+05:30' } }).takenAt).toBe('2026-12-01T09:14:22+05:30');
});

test('no zone written: the phone\'s own zone', () => {
  const got = exifMeta({ DateTime: '2026:12:01 09:14:22' }).takenAt as string;
  expect(got.slice(0, 19)).toBe('2026-12-01T09:14:22');
  expect(new Date(got).getTime()).toBe(new Date(2026, 11, 1, 9, 14, 22).getTime());
  expect(exifMeta({ DateTimeOriginal: '2026:12:01 09:14:22', OffsetTimeOriginal: 'odd' }).takenAt?.slice(0, 19)).toBe('2026-12-01T09:14:22');
});

test('missing, odd or empty: left out', () => {
  expect(exifMeta(null)).toEqual({});
  expect(exifMeta(undefined)).toEqual({});
  expect(exifMeta('x' as never)).toEqual({});
  expect(exifMeta({ DateTimeOriginal: '', DateTime: 'soon', GPSLatitude: 'north', GPSLongitude: 75 })).toEqual({});
  expect(exifMeta({ DateTimeOriginal: 20261201 })).toEqual({});
  expect(exifMeta({ GPSLatitude: 0, GPSLongitude: 0 })).toEqual({});
  expect(exifMeta({ GPSLatitude: 95, GPSLongitude: 75 })).toEqual({});
  expect(exifMeta({ GPSLatitude: 25, GPSLongitude: 190 })).toEqual({});
  expect(exifMeta({ GPSLatitude: [], GPSLongitude: 75 })).toEqual({});
  expect(exifMeta({ GPSLatitude: {}, GPSLongitude: 75 })).toEqual({});
  expect(exifMeta({ DateTimeOriginal: '2026:13:45 99:99:99' }).takenAt).toBeDefined();
});

test('localIso writes the zone', () => {
  const s = localIso(new Date(2026, 0, 2, 3, 4, 5));
  expect(s).toMatch(/^2026-01-02T03:04:05[+-]\d{2}:\d{2}$/);
  expect(new Date(s).getTime()).toBe(new Date(2026, 0, 2, 3, 4, 5).getTime());
});

test('localIso: zones west of UTC get a minus', () => {
  const d = new Date(Date.UTC(2026, 0, 2, 12, 0, 0));
  jest.spyOn(d, 'getTimezoneOffset').mockReturnValue(270);
  expect(localIso(d)).toMatch(/-04:30$/);
});
