import { describe, expect, it } from 'vitest';
import {
  appSheetImagePath,
  cropIndex,
  cropNameFor,
  cropsByAppSheetId,
  driveFileId,
  matchCrop,
  parseDate,
  splitCropName,
  text,
} from '../../../scripts/import/appsheet';

describe('AppSheet import helpers', () => {
  it('parses every date format in the sheet', () => {
    const d = '2026-04-24T00:00:00.000Z';
    expect(parseDate('4/24/2026').toISOString()).toBe(d);
    expect(parseDate('2026-04-24').toISOString()).toBe(d);
    expect(parseDate('24-Apr-2026').toISOString()).toBe(d);
    expect(parseDate(new Date(d)).toISOString()).toBe(d);
    expect(() => parseDate('soon')).toThrow('Unrecognised date');
    expect(() => parseDate('1-Foo-2026')).toThrow('Unrecognised date');
  });

  it('maps AppSheet crop ids and names to our crops', () => {
    const byId = cropsByAppSheetId([
      { ID: 17, Crop: 'Okra' },
      { ID: '9bab5d3c', Crop: 'Bottle Gourd' },
      { ID: null, Crop: 'x' },
    ]);
    expect(cropNameFor(17, byId)).toBe('Okra');
    expect(cropNameFor('9bab5d3c', byId)).toBe('Bottle Gourd');
    expect(cropNameFor('Palak', byId)).toBe('Palak');

    const index = cropIndex([
      { id: 1n, name: 'Cucumber', aliases: [{ alias: 'Kheera' }] },
      { id: 2n, name: 'Capsicum', aliases: [{ alias: 'Shimla Mirch' }, { alias: 'Green Pepper' }] },
      { id: 3n, name: 'Ridge Gourd', aliases: [{ alias: 'Tori' }] },
      { id: 4n, name: 'Methi leaves', aliases: [{ alias: 'Methi' }, { alias: 'Capsicum' }] },
    ]);
    expect(index.get('capsicum')).toBe(2n); // a name beats another crop's alias
    expect(matchCrop('Cucumber (Kheera)', index)).toBe(1n);
    expect(matchCrop('Green Pepper (Shimla Mirch)', index)).toBe(2n);
    expect(matchCrop('ridge gourd', index)).toBe(3n);
    expect(matchCrop('Turai (Tori)', index)).toBe(3n);
    expect(matchCrop('Methi', index)).toBe(4n);
    expect(matchCrop('Kiwi', index)).toBeUndefined();
    expect(splitCropName(' Onion (Pyaz) ')).toEqual({ name: 'Onion', alias: 'Pyaz' });
  });

  it('finds photos: Drive ids and AppSheet image files', () => {
    expect(driveFileId('https://drive.google.com/file/d/1ync-EY8_N/view?usp=sharing')).toBe('1ync-EY8_N');
    expect(driveFileId('https://drive.google.com/thumbnail?id=1OMA1axy&sz=w800')).toBe('1OMA1axy');
    expect(driveFileId('paste link')).toBeNull();
    expect(appSheetImagePath('Kota Natural Farm — Harvest Log_Images/78.Photo URL.212128.jpg')).not.toBeNull();
    expect(appSheetImagePath('C775D8FF_1_105_c.jpeg')).toBeNull();
    expect(text(null)).toBe('');
    expect(text(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
  });
});
