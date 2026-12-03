import AsyncStorage from '@react-native-async-storage/async-storage';
import { byFarmUse, recentRow, PICKS_KEPT, loadCropPicks, rememberCropPick, searchCrops, searchNames, suggestCrops } from '../../src/lib/cropSuggest';

const known = new Set(['okra', 'guava', 'palak', 'methi', 'tomato', 'brinjal', 'gourd', 'chilli']);

describe('suggestCrops', () => {
  test('recent and frequent first; old uses count less; unknown crops drop out', () => {
    const uses = [
      { cropId: 'guava', date: '2026-11-01' },
      { cropId: 'guava', date: '2026-11-02' },
      { cropId: 'guava', date: '2026-11-03' },
      { cropId: 'okra', date: '2026-12-01' },
      { cropId: 'okra', date: '2026-12-02' },
      { cropId: 'palak', date: '2026-12-02T10:00:00Z' },
      { cropId: 'neem', date: '2026-12-02' },
    ];
    expect(suggestCrops(uses, known, '2026-12-02')).toEqual(['okra', 'palak', 'guava']);
  });

  test('equal scores: the most recently used first; capped; a future date counts as today', () => {
    const uses = ['okra', 'guava', 'palak', 'methi', 'tomato', 'brinjal', 'gourd', 'chilli'].map((cropId) => ({ cropId, date: '2026-12-02' }));
    expect(suggestCrops(uses, known, '2026-12-02')).toHaveLength(6);
    expect(suggestCrops([{ cropId: 'okra', date: '2026-12-01' }, { cropId: 'guava', date: '2026-12-01' }, { cropId: 'okra', date: '2026-12-01' }].slice(1), known, '2026-12-01')).toEqual(['guava', 'okra']);
    expect(suggestCrops([{ cropId: 'okra', date: '2026-11-30' }, { cropId: 'guava', date: '2026-12-01' }], known, '2026-12-02', 1)).toEqual(['guava']);
    expect(suggestCrops([{ cropId: 'okra', date: '2026-12-09' }], known, '2026-12-02')).toEqual(['okra']);
    expect(suggestCrops([{ cropId: 'okra', date: 'bad' }], known, '2026-12-02')).toEqual(['okra']);
    expect(suggestCrops([{ cropId: 'okra', date: '2026-12-02' }, { cropId: 'okra', date: '2026-12-01' }, { cropId: 'guava', date: '2026-12-01' }], known, '2026-12-02')).toEqual(['okra', 'guava']);
    expect(suggestCrops([], known)).toEqual([]);
  });

  test('ties broken by the latest use', () => {
    // Same total weight; methi was used more recently.
    expect(suggestCrops([{ cropId: 'okra', date: '2026-12-02' }, { cropId: 'methi', date: '2026-12-02' }], known, '2026-12-02')).toEqual(['okra', 'methi']);
    expect(suggestCrops([{ cropId: 'okra', date: '2026-12-02' }, { cropId: 'methi', date: '2026-12-02T09:00' }], known, '2026-12-02')).toEqual(['methi', 'okra']);
  });
});

describe('searchCrops / searchNames', () => {
  const crops = [
    { name: 'Bottle Gourd', localName: 'लौकी' },
    { name: 'Gourd (Ridge)', localName: null },
    { name: 'Okra', localName: 'भिंडी' },
    { name: 'Sponge gourd' },
    { name: 'Guava', localName: 'अमरूद' },
  ];
  test('starts-with first, then word starts, then contains; case and spaces ignored', () => {
    expect(searchCrops(crops, '  GOURD ').map((c) => c.name)).toEqual(['Gourd (Ridge)', 'Bottle Gourd', 'Sponge gourd']);
    expect(searchCrops(crops, 'ourd').map((c) => c.name)).toEqual(['Bottle Gourd', 'Gourd (Ridge)', 'Sponge gourd']);
    expect(searchCrops(crops, 'go').map((c) => c.name)).toEqual(['Gourd (Ridge)', 'Bottle Gourd', 'Sponge gourd']);
    expect(searchCrops(crops, 'भिंडी').map((c) => c.name)).toEqual(['Okra']);
    expect(searchCrops(crops, 'zz')).toEqual([]);
    expect(searchCrops(crops, ' ')).toBe(crops);
    expect(searchNames(['b a', 'ab'], 'a', (x) => [x])).toEqual(['ab', 'b a']);
  });
});

describe('crop picks on the phone', () => {
  test('newest first, kept per scope, capped', async () => {
    expect(await loadCropPicks('farm.f1')).toEqual([]);
    await rememberCropPick('farm.f1', { cropId: 'okra', date: '2026-12-01' });
    await rememberCropPick('farm.f1', { cropId: 'guava', date: '2026-12-02' });
    expect(await loadCropPicks('farm.f1')).toEqual([{ cropId: 'guava', date: '2026-12-02' }, { cropId: 'okra', date: '2026-12-01' }]);
    expect(await loadCropPicks('worker.w1')).toEqual([]);
    for (let i = 0; i < PICKS_KEPT + 5; i++) await rememberCropPick('farm.f1', { cropId: 'palak', date: '2026-12-02' });
    expect(await loadCropPicks('farm.f1')).toHaveLength(PICKS_KEPT);
  });

  test('a storage failure never throws', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('full'));
    await expect(rememberCropPick('farm.f1', { cropId: 'okra', date: '2026-12-01' })).resolves.toBeUndefined();
  });
});

test("the farm's busy crops fill the Recent row after this phone's own picks", () => {
  const crops = [
    { id: 'a', recentHarvests: 0 },
    { id: 'b', recentHarvests: 5 },
    { id: 'c' },
    { id: 'd', recentHarvests: 9 },
    { id: 'e', recentHarvests: 5 },
  ];
  expect(byFarmUse(crops).map((c) => c.id)).toEqual(['d', 'b', 'e', 'a', 'c']);
  expect(recentRow([], crops)).toEqual(['d', 'b', 'e']);
  expect(recentRow(['e', 'a'], crops)).toEqual(['e', 'a', 'd', 'b']);
  expect(recentRow(['e', 'a'], crops, 3)).toEqual(['e', 'a', 'd']);
});
