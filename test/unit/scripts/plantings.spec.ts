import { describe, expect, it } from 'vitest';
import { planForest } from '../../../scripts/import/plantings';

const crops = new Map([['2', 'Brinjal'], ['e8926ea0', 'Sheesham']]);
const zones = new Map([['vegetable beds', 10n], ['shade net', 11n], ['native forest', 12n], ['boundary', 13n]]);

describe('AppSheet Plantings, Trees and Progress import', () => {
  it('plans plantings, mapping places, methods and statuses', () => {
    const plan = planForest(
      {
        plantings: [
          { ID: '1200a1fd', Crop: '2', 'Sow Date': new Date('2026-08-28T00:00:00Z'), Method: 'Transplant', Location: 'Vegetable Bed Area', 'Seed Qty (kg)': null, Saplings: 35, Status: 'Finished', Notes: 'Brinjal planting', Photo: 'Plantings_Images/1200a1fd.Photo.151315.jpg' },
          { ID: '38bb877e', Crop: 'Coriander', 'Sow Date': '9/26/2026', Method: 'Own Seed', Location: 'Shadenet', 'Seed Qty (kg)': 0.02, Saplings: null, Status: 'Growing (initial) ', Notes: null, Photo: null },
          { ID: '096a0958', Crop: '2', 'Sow Date': '10/11/2026', Method: null, Location: 'Other', 'Seed Qty (kg)': 0, Saplings: 25.4, Status: null, Notes: null, Photo: null },
          { ID: 'nozone', Crop: '2', 'Sow Date': '10/11/2026', Method: 'Purchased Seed', Location: null, Status: '' },
        ],
        trees: [],
        progress: [],
      },
      crops,
      zones,
    );
    expect(plan.unknown).toEqual({ zones: [], methods: [], statuses: [], health: [], trees: [] });
    expect(plan.plantings[0]).toEqual({
      appSheetId: '1200a1fd', clientId: 'appsheet:planting:1200a1fd', cropName: 'Brinjal', zoneId: 10n,
      sowDate: new Date('2026-08-28T00:00:00Z'), method: 'TRANSPLANT', status: 'FINISHED', seedKg: null, saplings: 35,
      notes: 'Brinjal planting', photos: [{ path: 'Plantings_Images/1200a1fd.Photo.151315.jpg' }],
    });
    expect(plan.plantings[1]).toMatchObject({ cropName: 'Coriander', zoneId: 11n, method: 'OWN_SEED', status: 'GROWING', seedKg: 0.02, saplings: null, notes: null, photos: [] });
    expect(plan.plantings[2]).toMatchObject({ zoneId: null, method: null, status: null, seedKg: null, saplings: 25 });
    expect(plan.plantings[3]).toMatchObject({ zoneId: null, method: 'PURCHASED_SEED', status: null });
  });

  it('plans trees and their checks with captioned photos', () => {
    const plan = planForest(
      {
        plantings: [],
        trees: [
          { ID: 'ee5c4797', Tag: 'S-001', Crop: 'e8926ea0', Zone: 'Native Forest', 'Tagged Date': '9/6/2026', Status: 'Healthy', Notes: null },
          { ID: 'notag', Tag: null, Crop: 'Neem', Zone: null, 'Tagged Date': null, Status: null, Notes: 'young' },
        ],
        progress: [
          {
            ID: '32809586', Tree: 'ee5c4797', Date: '9/6/2026', Notes: 'New leaves',
            'Photo Full': 'Progress_Images/32809586.Photo Full.033606.jpg', 'Photo Trunk': null,
            'Photo Leaves': 'Progress_Images/32809586.Photo Leaves.033606.jpg', 'Photo Extra': 'IMG_1.jpg',
          },
        ],
      },
      crops,
      zones,
    );
    expect(plan.trees).toEqual([
      { clientId: 'appsheet:tree:ee5c4797', tag: 'S-001', cropName: 'Sheesham', zoneId: 12n, taggedDate: new Date('2026-09-06T00:00:00Z'), health: 'HEALTHY', notes: null },
      { clientId: 'appsheet:tree:notag', tag: 'notag', cropName: 'Neem', zoneId: null, taggedDate: null, health: null, notes: 'young' },
    ]);
    expect(plan.checks).toEqual([
      {
        appSheetId: '32809586', clientId: 'appsheet:tree-check:32809586', treeClientId: 'appsheet:tree:ee5c4797',
        checkDate: new Date('2026-09-06T00:00:00Z'), notes: 'New leaves',
        photos: [
          { path: 'Progress_Images/32809586.Photo Full.033606.jpg', caption: 'Full' },
          { path: 'Progress_Images/32809586.Photo Leaves.033606.jpg', caption: 'Leaves' },
        ],
      },
    ]);
  });

  it('reports values it cannot map', () => {
    const plan = planForest(
      {
        plantings: [{ ID: 'p', Crop: '2', 'Sow Date': '9/1/2026', Method: 'Grafted', Location: 'Moon Field', Status: 'Wilting' }],
        trees: [{ ID: 't', Tag: 'S-9', Crop: '2', Zone: 'Moon Field', Status: 'Sick' }],
        progress: [{ ID: 'c', Tree: 'gone', Date: '9/1/2026' }],
      },
      crops,
      zones,
    );
    expect(plan.unknown).toEqual({ zones: ['Moon Field'], methods: ['Grafted'], statuses: ['Wilting'], health: ['Sick'], trees: ['gone'] });
    expect(plan.checks[0].treeClientId).toBe('');
  });

  it('refuses rows without an ID', () => {
    expect(() => planForest({ plantings: [{ ID: null }], trees: [], progress: [] }, crops, zones)).toThrow('A Plantings row has no ID');
  });
});
