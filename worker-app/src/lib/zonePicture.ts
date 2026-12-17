import { cropIcon, FALLBACK, type CropPicture } from './cropIcon';

/**
 * A picture and a colour for each zone (field) on worker screens, so a
 * worker who can't read can still find "Okra Field" (Gagan, Dec 2026).
 * The picture is the zone's main crop (set on the zone), else a crop word
 * in its name ("Okra Field", "Gourds"), else a kind of place ("Native
 * forest", "Shade net", "House area"), else a pin. Emoji only from Unicode
 * 13 or older, like crop pictures.
 */
export const PLACE_FALLBACK = '📍';

/** Place words, English and Hindi, lower case. */
const PLACES: Record<string, string> = {
  forest: '🌳', jungle: '🌳', जंगल: '🌳', miyawaki: '🌳', native: '🌲', देसी: '🌲',
  orchard: '🌳', bagh: '🌳', बाग़: '🌳', बाग: '🌳', fruit: '🍎',
  house: '🏠', home: '🏠', घर: '🏠', shed: '🛖', godown: '🛖', store: '🛖',
  shade: '⛺', net: '⛺', polyhouse: '⛺', nursery: '🪴',
  boundary: '🧱', fence: '🧱', wall: '🧱', मेड़: '🧱', gate: '🚪',
  vegetable: '🥬', vegetables: '🥬', veg: '🥬', सब्ज़ी: '🥬', सब्जी: '🥬', kitchen: '🥬', beds: '🥬', bed: '🥬', क्यारी: '🥬', vatika: '🥬', वाटिका: '🥬',
  pond: '💧', tank: '💧', well: '💧', tubewell: '💧', water: '💧', तालाब: '💧',
  compost: '♻️', khad: '♻️', खाद: '♻️', cow: '🐄', gaushala: '🐄', गौशाला: '🐄',
  herb: '🌿', herbs: '🌿', flower: '🌼', flowers: '🌼', फूल: '🌼',
  // Crops with no picture of their own that often name a field.
  gourd: '🎃', gourds: '🎃', bel: '🎃', बेल: '🎃', creeper: '🎃', creepers: '🎃',
  turmeric: '🟡', haldi: '🟡', हल्दी: '🟡',
};

const words = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[\s,/&-]+/).filter(Boolean);

/** The zone's picture: its crop, a crop in its name, a kind of place, else a pin. */
export function zonePicture(zone: { name: string; localName?: string | null; crop?: { name: string } | null }): CropPicture {
  if (zone.crop) {
    const pic = cropIcon(zone.crop);
    if (pic.image !== undefined || pic.text !== FALLBACK) return pic;
  }
  const named = cropIcon({ name: zone.name, localName: zone.localName });
  if (named.image !== undefined || named.text !== FALLBACK) return named;
  for (const w of [...words(zone.name), ...words(zone.localName ?? '')]) {
    if (PLACES[w]) return { text: PLACES[w] };
  }
  return { text: PLACE_FALLBACK };
}

/** Soft tile colours (light enough for dark text), one per zone by its id, so each field keeps its colour. */
export const ZONE_COLORS = ['#E8F3E0', '#FFF3D6', '#E3EEFA', '#FBE6E1', '#EFE7F7', '#E0F3F0', '#F6EEDC', '#F1F4D9'];

export function zoneColor(id: string): string {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 9973;
  return ZONE_COLORS[n % ZONE_COLORS.length];
}
