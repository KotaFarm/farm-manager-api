import { describe, expect, it } from 'vitest';
import sharp, { type Sharp } from 'sharp';
import { exifFromJpeg } from '../../../scripts/import/exif';

const jpeg = (exif?: Parameters<Sharp['withExif']>[0]) => {
  const img = sharp({ create: { width: 16, height: 16, channels: 3, background: '#3a5' } }).jpeg();
  return (exif ? img.withExif(exif) : img).toBuffer();
};

describe('exifFromJpeg', () => {
  it('reads the date taken with its zone, and the GPS place', async () => {
    const b = await jpeg({
      IFD0: { DateTime: '2026:12:02 10:00:00' },
      IFD2: { DateTimeOriginal: '2026:12:01 09:14:22', OffsetTimeOriginal: '+05:30' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '25/1 10/1 48/1', GPSLongitudeRef: 'W', GPSLongitude: '75/1 49/1 48/1' },
    });
    expect(exifFromJpeg(b)).toEqual({ takenAt: new Date('2026-12-01T03:44:22Z'), latitude: -25.18, longitude: -75.83 });
  });

  it('no zone written: the farm zone; no original date: the file date', async () => {
    expect(exifFromJpeg(await jpeg({ IFD2: { DateTimeOriginal: '2026:12:01 09:14:22' } })).takenAt).toEqual(new Date('2026-12-01T03:44:22Z'));
    expect(exifFromJpeg(await jpeg({ IFD2: { DateTimeOriginal: '2026:12:01 09:14:22' } }), '+00:00').takenAt).toEqual(new Date('2026-12-01T09:14:22Z'));
    expect(exifFromJpeg(await jpeg({ IFD0: { DateTime: '2026:11:30 18:00:00' } })).takenAt).toEqual(new Date('2026-11-30T12:30:00Z'));
  });

  it('nothing usable: all unknown', async () => {
    const none = { takenAt: null, latitude: null, longitude: null };
    expect(exifFromJpeg(await jpeg())).toEqual(none);
    expect(exifFromJpeg(Buffer.from('not a jpeg'))).toEqual(none);
    expect(exifFromJpeg(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer())).toEqual(none);
    expect(exifFromJpeg(await jpeg({ IFD2: { DateTimeOriginal: '1990:01:01 00:00:00' } }))).toEqual(none);
    expect(exifFromJpeg(await jpeg({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 0/1 0/1' } }))).toEqual(none);
    const cut = await jpeg({ IFD2: { DateTimeOriginal: '2026:12:01 09:14:22' } });
    expect(exifFromJpeg(cut.subarray(0, 30))).toEqual(none);
  });
});
