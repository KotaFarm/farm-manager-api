import { describe, expect, it } from 'vitest';
import { nameIndex, planDailyWork, splitMulti } from '../../../scripts/import/daily-work';

const types = nameIndex([
  { id: 1n, name: 'Weeding' },
  { id: 2n, name: 'Irrigation' },
  { id: 9n, name: 'Other' },
]);
const zones = nameIndex([
  { id: 10n, name: 'Vegetable Beds' },
  { id: 11n, name: 'Boundary' },
]);

describe('AppSheet Daily Work import', () => {
  it('splits multi-select cells', () => {
    expect(splitMulti('Harvesting , Planting , ')).toEqual(['Harvesting', 'Planting']);
    expect(splitMulti(null)).toEqual([]);
  });

  it('makes one line per category × zone, keeps the description and photos', () => {
    const plan = planDailyWork(
      [
        {
          ID: '365f7254',
          Timestamp: new Date('2026-11-10T19:40:51Z'),
          Category: 'Irrigation , weeding',
          Zone: 'Vegetable Beds , Boundary , Other',
          Description: '1. Weeds\n2. Water ',
          Photo: 'Daily Work_Images/365f7254.Photo.141132.jpg',
        },
      ],
      [
        { PhotoID: 'a', WorkID: '365f7254', Image: 'Photos_Images/a.Image.1.jpg' },
        { PhotoID: 'b', WorkID: '365f7254', Image: null }, // empty photo row
        { PhotoID: 'c', WorkID: '365f7254', Image: 'Daily Work_Images/365f7254.Photo.141132.jpg' }, // same file twice
      ],
      types,
      zones,
    );
    expect(plan.unknownTypes).toEqual([]);
    expect(plan.unknownZones).toEqual([]);
    expect(plan.orphanPhotos).toEqual([]);
    expect(plan.entries).toEqual([
      {
        appSheetId: '365f7254',
        clientId: 'appsheet:daily:365f7254',
        activityDate: new Date('2026-11-10T00:00:00Z'),
        description: '1. Weeds\n2. Water',
        lines: [
          { activityTypeId: 2n, zoneId: 10n },
          { activityTypeId: 2n, zoneId: 11n },
          { activityTypeId: 1n, zoneId: 10n },
          { activityTypeId: 1n, zoneId: 11n },
        ],
        photos: ['Daily Work_Images/365f7254.Photo.141132.jpg', 'Photos_Images/a.Image.1.jpg'],
      },
    ]);
  });

  it('falls back to Other with no zone, and numeric ids work', () => {
    const plan = planDailyWork(
      [{ ID: 4, Timestamp: '4/21/2026 3:45:51', Category: null, Zone: 'Other', Description: null, Photo: null }],
      [{ PhotoID: 'x', WorkID: 4, Image: 'Photos_Images/x.Image.2.jpg' }],
      types,
      zones,
    );
    expect(plan.entries[0]).toMatchObject({
      clientId: 'appsheet:daily:4',
      activityDate: new Date('2026-04-21T00:00:00Z'),
      description: null,
      lines: [{ activityTypeId: 9n, zoneId: null }],
      photos: ['Photos_Images/x.Image.2.jpg'],
    });
  });

  it('reports unknown categories and zones, duplicates once, and stray photos', () => {
    const plan = planDailyWork(
      [
        { ID: '1', Timestamp: '3/16/2026', Category: 'Pruning , Weeding , Weeding', Zone: 'Vatika , Boundary , Boundary', Description: 'x', Photo: null },
        { ID: '2', Timestamp: '3/17/2026', Category: 'Pruning', Zone: 'Vatika', Description: 'y', Photo: null },
      ],
      [{ PhotoID: 'z', WorkID: 'gone', Image: 'Photos_Images/z.Image.3.jpg' }],
      types,
      zones,
    );
    expect(plan.unknownTypes).toEqual(['Pruning']);
    expect(plan.unknownZones).toEqual(['Vatika']);
    expect(plan.entries[0].lines).toEqual([{ activityTypeId: 1n, zoneId: 11n }]);
    expect(plan.orphanPhotos).toEqual(['Photos_Images/z.Image.3.jpg']);
  });

  it('refuses a row without an ID', () => {
    expect(() => planDailyWork([{ ID: null, Timestamp: '3/16/2026' }], [], types, zones)).toThrow('no ID');
  });
});
