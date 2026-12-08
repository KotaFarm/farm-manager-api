/**
 * A small picture for a crop tile, so workers who can't read can still
 * find their crop (Gagan, Dec 2026: "if they can not read they can see").
 *
 * Mostly emoji: nothing to download, works offline, every phone draws
 * them in colour. Only emoji from Unicode 13 (2020) or older, so older
 * Android phones don't show an empty box (no 🫛 / 🫘). Crops with no clear
 * emoji (okra, radish, beetroot, the gourds, peas, chana, urad…) get a
 * small bundled drawing instead (`PICTURES`: our own drawings,
 * `src/images/crops/svg/`, made into ~2 KB PNGs by `scripts/crop-pictures.py`).
 * Anything else gets `FALLBACK`, a plain sprout, rather than a picture of
 * some other crop that would mislead.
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
  broccoli: '🥦', ब्रोकली: '🥦',
  carrot: '🥕', gajar: '🥕', गाजर: '🥕',
  potato: '🥔', aloo: '🥔', आलू: '🥔',
  'sweet potato': '🍠', शकरकंद: '🍠',
  peanut: '🥜', peanuts: '🥜', groundnut: '🥜', मूंगफली: '🥜',
  brinjal: '🍆', eggplant: '🍆', baingan: '🍆', बैंगन: '🍆',
  garlic: '🧄', lehsun: '🧄', लहसुन: '🧄',
  onion: '🧅', pyaz: '🧅', प्याज़: '🧅', प्याज: '🧅',
  corn: '🌽', maize: '🌽', bhutta: '🌽', मक्का: '🌽',
  capsicum: '🫑', 'bell pepper': '🫑', 'शिमला मिर्च': '🫑',
  chilli: '🌶️', chili: '🌶️', mirchi: '🌶️', मिर्च: '🌶️',
  cucumber: '🥒', kheera: '🥒', खीरा: '🥒',
  guava: '🍏', amrood: '🍏', अमरूद: '🍏',
  lemon: '🍋', nimbu: '🍋', नींबू: '🍋', mango: '🥭', aam: '🥭', आम: '🥭',
  banana: '🍌', केला: '🍌', watermelon: '🍉', तरबूज: '🍉', melon: '🍈', muskmelon: '🍈', खरबूजा: '🍈',
  pumpkin: '🎃', कद्दू: '🎃', mushroom: '🍄', grapes: '🍇', strawberry: '🍓', orange: '🍊', संतरा: '🍊',
  pineapple: '🍍', coconut: '🥥', नारियल: '🥥', avocado: '🥑', apple: '🍎', सेब: '🍎',
  wheat: '🌾', गेहूं: '🌾', rice: '🌾', धान: '🌾', bajra: '🌾', बाजरा: '🌾', grass: '🌾', घास: '🌾',
};

const okra = require('../images/crops/okra.png');
const radish = require('../images/crops/radish.png');
const beetroot = require('../images/crops/beetroot.png');
const bottleGourd = require('../images/crops/bottle-gourd.png');
const ridgeGourd = require('../images/crops/ridge-gourd.png');
const spongeGourd = require('../images/crops/sponge-gourd.png');
const bitterGourd = require('../images/crops/bitter-gourd.png');
const peas = require('../images/crops/peas.png');
const chana = require('../images/crops/chana.png');
const urad = require('../images/crops/urad.png');
const methiSeeds = require('../images/crops/methi-seeds.png');
const cauliflower = require('../images/crops/cauliflower.png');
const pomegranate = require('../images/crops/pomegranate.png');
const amla = require('../images/crops/amla.png');

/** Bundled drawings, same keys as `ICONS`; checked before the emoji. */
const PICTURES: Record<string, number> = {
  okra, bhindi: okra, 'lady finger': okra, भिंडी: okra,
  radish, mooli: radish, मूली: radish,
  beetroot, beet: beetroot, chukandar: beetroot, चुकंदर: beetroot,
  'bottle gourd': bottleGourd, lauki: bottleGourd, ghiya: bottleGourd, लौकी: bottleGourd,
  'ridge gourd': ridgeGourd, tori: ridgeGourd, turai: ridgeGourd, तोरई: ridgeGourd,
  'sponge gourd': spongeGourd, nenua: spongeGourd, gilki: spongeGourd, नेनुआ: spongeGourd,
  'bitter gourd': bitterGourd, karela: bitterGourd, करेला: bitterGourd,
  peas, 'green peas': peas, pea: peas, matar: peas, मटर: peas,
  chana, chickpea: chana, gram: chana, चना: chana,
  urad, 'urad dal': urad, 'black gram': urad, उड़द: urad,
  'methi seeds': methiSeeds, 'fenugreek seeds': methiSeeds, 'मेथी दाना': methiSeeds,
  cauliflower, 'phool gobhi': cauliflower, 'फूल गोभी': cauliflower,
  pomegranate, anar: pomegranate, अनार: pomegranate,
  amla, 'indian gooseberry': amla, आंवला: amla,
};

/** A crop's picture: a bundled drawing (`image`, for `<Image source>`) or an emoji (`text`). */
export type CropPicture = { image: number; text?: undefined } | { text: string; image?: undefined };

const clean = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

const pick = (key: string): CropPicture | null => (PICTURES[key] ? { image: PICTURES[key] } : ICONS[key] ? { text: ICONS[key] } : null);

/** The crop's picture: whole English or Hindi name first, then any word of them; else `FALLBACK`. */
export function cropIcon(crop: { name: string; localName?: string | null }): CropPicture {
  const names = [crop.name, crop.localName ?? ''].map(clean).filter(Boolean);
  for (const n of names) {
    const found = pick(n);
    if (found) return found;
  }
  for (const n of names) {
    for (const w of n.split(/[\s,/&-]+/)) {
      const found = pick(w);
      if (found) return found;
    }
  }
  return { text: FALLBACK };
}
