/**
 * Kinds of farm infrastructure. Water sources can feed an irrigation
 * system (FarmAsset.sourceId). The app shows the labels; keys are stored.
 */
export const ASSET_KINDS = {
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
} as const;
export type AssetKind = keyof typeof ASSET_KINDS;

/** Kinds that can feed water to an irrigation system. */
export const WATER_SOURCES: readonly AssetKind[] = ['tubewell', 'borewell', 'well', 'pond', 'tank', 'canal', 'pump'];

/** Kinds of farm documents. */
export const DOCUMENT_KINDS = {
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
  /** Written by Claude (farm review), not uploaded by a person. */
  ai_review: 'AI farm review',
  other: 'Other',
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

/**
 * Layers of a planted forest (Miyawaki: tall trees over trees over small
 * trees over shrubs), tallest first. `ZonePlant.layer` stores the key.
 */
export const PLANT_LAYERS = {
  canopy: 'Tall trees (top layer)',
  tree: 'Trees',
  sub_tree: 'Small trees',
  shrub: 'Shrubs',
} as const;
export type PlantLayer = keyof typeof PLANT_LAYERS;

/** How fast a plant grows (`ZonePlant.growth`). */
export const PLANT_GROWTH = { fast: 'Fast', medium: 'Medium', slow: 'Slow' } as const;
