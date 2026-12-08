import { FALLBACK, cropIcon } from '../../src/lib/cropIcon';

describe('cropIcon', () => {
  test('whole English or Hindi name', () => {
    expect(cropIcon({ name: 'Tomato', localName: 'टमाटर' })).toBe('🍅');
    expect(cropIcon({ name: 'Green Peas' })).toBe('🟢');
    expect(cropIcon({ name: 'Methi leaves', localName: 'मेथी' })).toBe('🌿');
    expect(cropIcon({ name: 'Methi seeds', localName: 'मेथी दाना' })).toBe('🟡');
    expect(cropIcon({ name: 'Unknown thing', localName: 'पत्ता गोभी' })).toBe('🥬');
  });

  test('a word of the name, ignoring brackets and case', () => {
    expect(cropIcon({ name: 'Desi TOMATO (cherry)' })).toBe('🍅');
    expect(cropIcon({ name: 'Red Chilli' })).toBe('🌶️');
    expect(cropIcon({ name: 'Napier Grass' })).toBe('🌾');
    expect(cropIcon({ name: 'Broccoli & Kale' })).toBe('🥦');
  });

  test('no picture: a sprout, never another crop', () => {
    expect(cropIcon({ name: 'Okra', localName: 'भिंडी' })).toBe(FALLBACK);
    expect(cropIcon({ name: 'Kalibatli', localName: null })).toBe(FALLBACK);
    expect(cropIcon({ name: '' })).toBe(FALLBACK);
  });
});
