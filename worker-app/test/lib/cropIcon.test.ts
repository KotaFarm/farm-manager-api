import { FALLBACK, cropIcon } from '../../src/lib/cropIcon';

const drawing = (crop: { name: string; localName?: string | null }) => cropIcon(crop).image;
const emoji = (crop: { name: string; localName?: string | null }) => cropIcon(crop).text;

describe('cropIcon', () => {
  test('whole English or Hindi name', () => {
    expect(emoji({ name: 'Tomato', localName: 'टमाटर' })).toBe('🍅');
    expect(emoji({ name: 'Methi leaves', localName: 'मेथी' })).toBe('🌿');
    expect(emoji({ name: 'Unknown thing', localName: 'पत्ता गोभी' })).toBe('🥬');
  });

  test('crops with no clear emoji get their own drawing, never a shared one', () => {
    const names = ['Okra', 'Radish', 'Beetroot', 'Bottle Gourd', 'Ridge Gourd', 'Sponge Gourd', 'Bitter Gourd', 'Green Peas', 'Chana', 'Urad Dal', 'Methi seeds', 'Cauliflower', 'Pomegranate', 'Amla'];
    const pics = names.map((name) => drawing({ name }));
    pics.forEach((p) => expect(p).toBeDefined());
    expect(new Set(pics).size).toBe(names.length);
    expect(cropIcon({ name: 'Okra' }).text).toBeUndefined();
    // By Hindi name too, and a drawing wins over an emoji word.
    expect(drawing({ name: 'Lauki ki bel', localName: 'लौकी' })).toBe(drawing({ name: 'Bottle Gourd' }));
    expect(drawing({ name: 'Desi Matar' })).toBe(drawing({ name: 'Green Peas' }));
  });

  test('a word of the name, ignoring brackets and case', () => {
    expect(emoji({ name: 'Desi TOMATO (cherry)' })).toBe('🍅');
    expect(emoji({ name: 'Red Chilli' })).toBe('🌶️');
    expect(emoji({ name: 'Napier Grass' })).toBe('🌾');
    expect(emoji({ name: 'Broccoli & Kale' })).toBe('🥦');
  });

  test('no picture: a sprout, never another crop', () => {
    expect(emoji({ name: 'Kalibatli', localName: null })).toBe(FALLBACK);
    expect(emoji({ name: '' })).toBe(FALLBACK);
  });
});
