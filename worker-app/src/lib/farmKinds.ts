import type { FarmAsset } from './types';

/**
 * Infrastructure and document kinds with their labels. The same lists as
 * the API's src/modules/farm-definition/kinds.ts (keep them in step); kept
 * here so the screens work offline.
 */
export const ASSET_KINDS: Record<string, string> = {
  tubewell: 'Tubewell',
  borewell: 'Borewell',
  well: 'Open well',
  pond: 'Pond',
  tank: 'Water tank',
  canal: 'Canal',
  pump: 'Pump',
  drip: 'Drip irrigation',
  sprinkler: 'Sprinkler',
  pipeline: 'Pipeline',
  shade_net: 'Shade net',
  polyhouse: 'Polyhouse',
  nursery: 'Nursery',
  compost: 'Compost / vermicompost',
  fence: 'Fencing',
  shed: 'Shed / store',
  solar: 'Solar panel',
  other: 'Other',
};

/** Kinds that can feed water to an irrigation system. */
export const WATER_SOURCES = ['tubewell', 'borewell', 'well', 'pond', 'tank', 'canal', 'pump'];

/** Kinds that take water from a source (they get a "Fed by" picker). */
export const IRRIGATION = ['drip', 'sprinkler', 'pipeline'];

export const DOCUMENT_KINDS: Record<string, string> = {
  land_record: 'Land record',
  lease: 'Lease / agreement',
  certificate: 'Certificate (organic…)',
  electricity: 'Electricity connection',
  water: 'Water / borewell permit',
  soil_test: 'Soil test',
  water_test: 'Water test',
  subsidy: 'Subsidy / scheme',
  insurance: 'Insurance',
  bill: 'Bill / receipt',
  map: 'Map / layout',
  ai_review: 'AI farm review',
  other: 'Other',
};

/** The label for a kind, or the key itself for one this app doesn't know yet. */
export function kindLabel(kinds: Record<string, string>, key: string): string {
  return kinds[key] ?? key;
}

/** "Tubewell · Food forest · not working" / "Drip irrigation · fed by Tubewell 1". */
export function assetLine(a: FarmAsset): string {
  return [
    kindLabel(ASSET_KINDS, a.kind),
    a.zone?.name,
    a.source ? `fed by ${a.source.name}` : null,
    a.working ? null : 'not working',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Layers of a planted forest, tallest first, and how fast plants grow. The
 * same as the API's PLANT_LAYERS / PLANT_GROWTH (keep them in step).
 */
export const PLANT_LAYERS: Record<string, string> = {
  canopy: 'Tall trees (top layer)',
  tree: 'Trees',
  sub_tree: 'Small trees',
  shrub: 'Shrubs',
};
export const PLANT_GROWTH: Record<string, string> = { fast: 'Fast', medium: 'Medium', slow: 'Slow' };
