import { describe, expect, it } from 'vitest';
import { appPhotoPath, driveName } from '../../../scripts/import/drive-copy';

const base = 'https://x.supabase.co/storage/v1/object/public/farm-photos/';

describe('appPhotoPath', () => {
  it('gives the bucket path of a photo taken in the app', () => {
    expect(appPhotoPath(`${base}farm/activities/2026-12/abc%20d.jpg`, 'farm-photos')).toBe('farm/activities/2026-12/abc d.jpg');
  });
  it('leaves out AppSheet imports and other sites', () => {
    expect(appPhotoPath(`${base}farm/activities/appsheet/a-1.jpg`, 'farm-photos')).toBeNull();
    expect(appPhotoPath('https://drive.google.com/file/d/1/view', 'farm-photos')).toBeNull();
  });
});

describe('driveName', () => {
  it('names a photo by its India date and the start of its id', () => {
    expect(driveName('farm/activities/2026-12/544263d7-b2d7.JPG', new Date('2026-12-03T20:00:00Z'))).toBe('Kovana app 2026-12-04 544263d7.jpg');
  });
  it('copes with a file with no extension', () => {
    expect(driveName('farm/x/abc', new Date('2026-12-01T00:00:00Z'))).toBe('Kovana app 2026-12-01 abc.jpg');
  });
});
