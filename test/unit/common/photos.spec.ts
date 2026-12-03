import { BadRequestException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { farmPhotoPrefix, ownFarmPhotos } from '../../../src/common/utils/photos';

const OWN = 'https://s.co/storage/v1/object/public/farm-photos/f1/activities/2026-12/a.jpg';

describe('ownFarmPhotos', () => {
  it('accepts photos uploaded to this farm and marks them as ours', () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co/');
    expect(ownFarmPhotos('f1', [{ url: OWN, source: PhotoSource.EXTERNAL, caption: 'Soil' }])).toEqual([
      { url: OWN, source: PhotoSource.SUPABASE, caption: 'Soil', takenAt: null, latitude: null, longitude: null },
    ]);
  });

  it('no photos is fine', () => {
    expect(ownFarmPhotos('f1', undefined)).toEqual([]);
    expect(ownFarmPhotos('f1', [])).toEqual([]);
  });

  it.each([
    ['another site', 'https://evil.example/p.jpg'],
    ['another farm', 'https://s.co/storage/v1/object/public/farm-photos/f2/a.jpg'],
    ['a farm id that only starts the same', 'https://s.co/storage/v1/object/public/farm-photos/f10/a.jpg'],
    ['climbing out of the folder', 'https://s.co/storage/v1/object/public/farm-photos/f1/../f2/a.jpg'],
    ['extra query', `${OWN}?download=1`],
    ['a fragment', `${OWN}#x`],
  ])('refuses %s', (_name, url) => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    expect(() => ownFarmPhotos('f1', [{ url: OWN }, { url }])).toThrow(BadRequestException);
  });

  it('refuses every photo when storage is not set up', () => {
    vi.stubEnv('SUPABASE_URL', '');
    expect(farmPhotoPrefix('f1')).toBeNull();
    vi.stubEnv('SUPABASE_URL', undefined);
    expect(farmPhotoPrefix('f1')).toBeNull();
    expect(() => ownFarmPhotos('f1', [{ url: OWN }])).toThrow(BadRequestException);
  });

  it('uses the bucket from the environment', () => {
    vi.stubEnv('SUPABASE_URL', 'https://s.co');
    vi.stubEnv('SUPABASE_STORAGE_BUCKET', 'pics');
    expect(farmPhotoPrefix('f1')).toBe('https://s.co/storage/v1/object/public/pics/f1/');
  });
});
