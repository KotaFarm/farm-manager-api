/**
 * A small picture for a crop tile, so workers who can't read can still
 * find their crop (Gagan, Dec 2026: "if they can not read they can see").
 *
 * Emoji, not image files: nothing to download or bundle, works offline,
 * and every phone draws them in colour. Only emoji from Unicode 13 (2020)
 * or older, so older Android phones don't show an empty box (no 🫛 / 🫘).
 * Crops with no clear emoji (okra, radish, gourds…) get `FALLBACK`, a
 * plain sprout, rather than a picture of some other crop that would
 * mislead.
 *
 * Matched by the crop's English name, any of its words, or its Hindi
 * name, so renamed crops ("Tomato (desi)") and new farms' crops still get
 * a picture.
 */
export const FALLBACK = '🌱';

/** Keys are lower-case whole names or single words, English or Hindi. */
const ICONS: Record<string, string> = {
  tomato: '🍅', tamatar: '🍅', टमाटर: '🍅',
  palak: '🥬', spinach: '🥬', पालक: '🥬', bathua: '🥬', बथुआ: '🥬',
  cabbage: '🥬', 'पत्ता गोभी': '🥬', lettuce: '🥬', 'methi leaves': '🌿', 'fenugreek leaves': '🌿', मेथी: '🌿',
  coriander: '🌿', dhaniya: '🌿', धनिया: '🌿', tulsi: '🌿', तुलसी: '🌿', basil: '🌿', mint: '🌿', pudina: '🌿',
  cauliflower: '🥦', 'फूल गोभी': '🥦', broccoli: '🥦', ब्रोकली: '🥦',
  carrot: '🥕', gajar: '🥕', गाजर: '🥕',
  potato: '🥔', aloo: '🥔', आलू: '🥔',
  'sweet potato': '🍠', शकरकंद: '🍠',
  peas: '🟢', 'green peas': '🟢', matar: '🟢', मटर: '🟢',
  chana: '🟤', chickpea: '🟤', चना: '🟤', urad: '⚫', 'urad dal': '⚫', उड़द: '⚫',
  peanut: '🥜', peanuts: '🥜', groundnut: '🥜', मूंगफली: '🥜',
  'methi seeds': '🟡', 'fenugreek seeds': '🟡', 'मेथी दाना': '🟡',
  brinjal: '🍆', eggplant: '🍆', baingan: '🍆', बैंगन: '🍆',
  garlic: '🧄', lehsun: '🧄', लहसुन: '🧄',
  onion: '🧅', pyaz: '🧅', प्याज़: '🧅', प्याज: '🧅',
  corn: '🌽', maize: '🌽', bhutta: '🌽', मक्का: '🌽',
  capsicum: '🫑', 'bell pepper': '🫑', 'शिमला मिर्च': '🫑',
  chilli: '🌶️', chili: '🌶️', mirchi: '🌶️', मिर्च: '🌶️',
  cucumber: '🥒', kheera: '🥒', खीरा: '🥒',
  guava: '🍏', amrood: '🍏', अमरूद: '🍏',
  pomegranate: '🍎', anar: '🍎', अनार: '🍎',
  lemon: '🍋', nimbu: '🍋', नींबू: '🍋', mango: '🥭', aam: '🥭', आम: '🥭',
  banana: '🍌', केला: '🍌', watermelon: '🍉', तरबूज: '🍉', melon: '🍈', muskmelon: '🍈', खरबूजा: '🍈',
  pumpkin: '🎃', कद्दू: '🎃', mushroom: '🍄', grapes: '🍇', strawberry: '🍓', orange: '🍊', संतरा: '🍊',
  pineapple: '🍍', coconut: '🥥', नारियल: '🥥', avocado: '🥑', apple: '🍎', सेब: '🍎',
  wheat: '🌾', गेहूं: '🌾', rice: '🌾', धान: '🌾', bajra: '🌾', बाजरा: '🌾', grass: '🌾', घास: '🌾',
};

const clean = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

/** The crop's picture: whole English or Hindi name first, then any word of them; else `FALLBACK`. */
export function cropIcon(crop: { name: string; localName?: string | null }): string {
  const names = [crop.name, crop.localName ?? ''].map(clean).filter(Boolean);
  for (const n of names) if (ICONS[n]) return ICONS[n];
  for (const n of names) {
    for (const w of n.split(/[\s,/&-]+/)) if (ICONS[w]) return ICONS[w];
  }
  return FALLBACK;
}
