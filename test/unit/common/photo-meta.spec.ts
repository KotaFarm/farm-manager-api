import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { photoMeta, PhotoMetaInput } from '../../../src/common/utils/photo-meta.dto';
import { ActivityPhotoInput } from '../../../src/modules/activities/dto/activity.dto';
import { HarvestPhotoInput } from '../../../src/modules/harvests/dto/harvest.dto';
import { PhotoInput } from '../../../src/modules/plantings/dto/planting.dto';
import { check } from '../../helpers/validate';

const NOW = Date.parse('2026-12-03T00:00:00Z');

describe('photoMeta', () => {
  it('keeps the date taken and the place', () => {
    expect(photoMeta({ takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.1800004, longitude: 75.83 }, NOW)).toEqual({
      takenAt: new Date('2026-12-01T03:44:22Z'),
      latitude: 25.18,
      longitude: 75.83,
    });
  });

  it('nothing sent: nothing known', () => {
    expect(photoMeta({}, NOW)).toEqual({ takenAt: null, latitude: null, longitude: null });
  });

  it('drops wrong camera clocks and half or empty places', () => {
    expect(photoMeta({ takenAt: '1999-12-31T23:00:00Z' }, NOW).takenAt).toBeNull();
    expect(photoMeta({ takenAt: '2026-12-04T01:00:00Z' }, NOW).takenAt).toBeNull();
    expect(photoMeta({ takenAt: '2026-12-03T20:00:00Z' }, NOW).takenAt).toEqual(new Date('2026-12-03T20:00:00Z'));
    expect(photoMeta({ latitude: 25 }, NOW)).toMatchObject({ latitude: null, longitude: null });
    expect(photoMeta({ longitude: 75 }, NOW)).toMatchObject({ latitude: null, longitude: null });
    expect(photoMeta({ latitude: 0, longitude: 0 }, NOW)).toMatchObject({ latitude: null, longitude: null });
    expect(photoMeta({ takenAt: '2026-12-01T09:14:22Z' }).takenAt).toEqual(new Date('2026-12-01T09:14:22Z'));
  });

  it('every photo input takes when and where, checked', async () => {
    for (const Dto of [PhotoMetaInput, ActivityPhotoInput, HarvestPhotoInput, PhotoInput]) {
      const url = Dto === PhotoMetaInput ? {} : { url: 'https://s.co/a.jpg' };
      expect((await check(Dto, { ...url, takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.18, longitude: 75.83 })).errors).toHaveLength(0);
      expect((await check(Dto, { ...url, takenAt: 'yesterday', latitude: 91, longitude: -181 })).properties).toEqual(['takenAt', 'latitude', 'longitude']);
    }
  });
});
