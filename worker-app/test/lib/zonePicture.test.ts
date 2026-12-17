import { FALLBACK } from '../../src/lib/cropIcon';
import { PLACE_FALLBACK, ZONE_COLORS, zoneColor, zonePicture } from '../../src/lib/zonePicture';

test('a zone shows its crop, a crop in its name, a kind of place, else a pin', () => {
  // The zone's main crop first.
  expect(zonePicture({ name: 'North plot', crop: { name: 'Tomato' } })).toEqual({ text: '🍅' });
  // A crop with no picture falls through to the name.
  expect(zonePicture({ name: 'Turmeric Field', crop: { name: 'Turmeric' } })).toEqual({ text: '🟡' });
  expect(zonePicture({ name: 'Gourds' })).toEqual({ text: '🎃' });
  // A crop word in the name: a bundled drawing or an emoji.
  expect(zonePicture({ name: 'Okra Field' }).image).toBeDefined();
  expect(zonePicture({ name: 'Broccoli & Tomato', crop: null })).toEqual({ text: '🥦' });
  expect(zonePicture({ name: 'Okra', crop: { name: 'Okra' } }).image).toBeDefined();
  // Places, by English or Hindi words.
  expect(zonePicture({ name: 'Native Forest' })).toEqual({ text: '🌲' });
  expect(zonePicture({ name: 'Food Forest' })).toEqual({ text: '🌳' });
  expect(zonePicture({ name: 'House Area' })).toEqual({ text: '🏠' });
  expect(zonePicture({ name: 'Shade net (new)' })).toEqual({ text: '⛺' });
  expect(zonePicture({ name: 'Plot 4', localName: 'मेड़' })).toEqual({ text: '🧱' });
  expect(zonePicture({ name: 'Plot 4' })).toEqual({ text: PLACE_FALLBACK });
  expect(zonePicture({ name: 'Plot 4' }).text).not.toBe(FALLBACK);
});

test('each zone keeps one soft colour by its id', () => {
  expect(ZONE_COLORS).toContain(zoneColor('7'));
  expect(zoneColor('7')).toBe(zoneColor('7'));
  expect(new Set(['1', '2', '3', '4', '5', '6', '7', '8'].map(zoneColor)).size).toBeGreaterThan(3);
});
