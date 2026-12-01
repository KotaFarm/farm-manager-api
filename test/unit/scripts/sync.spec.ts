import { describe, expect, it } from 'vitest';
import { changes, hasPhoto, isEmpty, photoFileName, sameLines } from '../../../scripts/import/sync';

describe('AppSheet sync helpers', () => {
  it('finds changed fields, comparing dates by day and numbers by value', () => {
    const current = {
      date: new Date('2026-08-03T00:00:00Z'), kg: { toNumber: () => 3 }, amount: 120, notes: null, crop: 9n, name: 'Okra',
    };
    expect(changes(current, { date: new Date('2026-08-03T00:00:00Z'), kg: 3, amount: 120, notes: '', crop: 9n, name: 'Okra' })).toEqual({});
    expect(changes(current, { date: new Date('2026-08-04T00:00:00Z'), kg: 3.5, amount: 120, notes: 'late', crop: 10n, name: 'Okra' }))
      .toEqual({ date: new Date('2026-08-04T00:00:00Z'), kg: 3.5, notes: 'late', crop: 10n });
    expect(changes({ status: 'GROWING' }, { status: null })).toEqual({ status: null });
    expect(isEmpty({})).toBe(true);
    expect(isEmpty({ a: 1 })).toBe(false);
  });

  it('compares lines by type and zone, in order', () => {
    const a = [{ activityTypeId: 1n, zoneId: 2n }, { activityTypeId: 3n, zoneId: null }];
    expect(sameLines(a, [{ activityTypeId: 1n, zoneId: 2n }, { activityTypeId: 3n, zoneId: null }])).toBe(true);
    expect(sameLines(a, [{ activityTypeId: 3n, zoneId: null }, { activityTypeId: 1n, zoneId: 2n }])).toBe(false);
  });

  it('names photo files and finds them among saved URLs', () => {
    expect(photoFileName('abc', 0, '.jpg')).toBe('abc-1.jpg');
    expect(photoFileName('abc', 2, '.png', 'Full')).toBe('abc-full.png');
    expect(hasPhoto(['https://x/storage/v1/object/public/farm-photos/f/a/abc-1.jpg'], 'abc-1.jpg')).toBe(true);
    expect(hasPhoto(['https://x/f/a/xabc-1.jpg'], 'abc-1.jpg')).toBe(false);
  });
});
