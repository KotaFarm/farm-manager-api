/**
 * Turns the AppSheet "Plantings", "Trees" and "Progress" tabs into
 * plantings, tagged trees and tree checks.
 * Pure: no database or files. scripts/import-appsheet-plantings.ts does I/O.
 */
import type { PlantingMethod, PlantingStatus, TreeHealth } from '@prisma/client';
import { type Row, appSheetImagePath, cropNameFor, parseDate, text } from './appsheet';

/** AppSheet place names that differ from our zone names. "Other" = no zone. */
const ZONE_ALIASES: Record<string, string | null> = {
  'vegetable bed area': 'vegetable beds',
  shadenet: 'shade net',
  other: null,
};

const METHODS: Record<string, PlantingMethod> = {
  transplant: 'TRANSPLANT',
  nursery: 'NURSERY',
  'own seed': 'OWN_SEED',
  'purchased seed': 'PURCHASED_SEED',
};

const HEALTH: Record<string, TreeHealth> = { healthy: 'HEALTHY', unhealthy: 'UNHEALTHY', dead: 'DEAD' };

/** The four photo columns of the Progress tab, with their captions. */
const CHECK_PHOTOS: [string, string][] = [
  ['Photo Full', 'Full'],
  ['Photo Trunk', 'Trunk'],
  ['Photo Leaves', 'Leaves'],
  ['Photo Extra', 'Extra'],
];

export interface PlannedPhoto {
  path: string;
  caption?: string;
}

export interface PlannedPlanting {
  appSheetId: string;
  clientId: string;
  cropName: string;
  zoneId: bigint | null;
  sowDate: Date;
  method: PlantingMethod | null;
  status: PlantingStatus | null;
  seedKg: number | null;
  saplings: number | null;
  notes: string | null;
  photos: PlannedPhoto[];
}

export interface PlannedTree {
  clientId: string;
  tag: string;
  cropName: string;
  zoneId: bigint | null;
  taggedDate: Date | null;
  health: TreeHealth | null;
  notes: string | null;
}

export interface PlannedCheck {
  appSheetId: string;
  clientId: string;
  treeClientId: string;
  checkDate: Date;
  notes: string | null;
  photos: PlannedPhoto[];
}

export interface ForestPlan {
  plantings: PlannedPlanting[];
  trees: PlannedTree[];
  checks: PlannedCheck[];
  /** Values with no match: fix the data or the seed before importing. */
  unknown: { zones: string[]; methods: string[]; statuses: string[]; health: string[]; trees: string[] };
}

function num(v: Row[string]): number | null {
  const s = text(v);
  return s && Number(s) > 0 ? Number(s) : null;
}

/** Plan all three tabs. `zones` is our zone index (lower-case name → id). */
export function planForest(
  input: { plantings: Row[]; trees: Row[]; progress: Row[] },
  cropsById: Map<string, string>,
  zones: Map<string, bigint>,
): ForestPlan {
  const unknown = { zones: new Set<string>(), methods: new Set<string>(), statuses: new Set<string>(), health: new Set<string>(), trees: new Set<string>() };

  const zoneFor = (cell: Row[string]): bigint | null => {
    const raw = text(cell);
    if (!raw) return null;
    const key = raw.toLowerCase();
    const name = key in ZONE_ALIASES ? ZONE_ALIASES[key] : key;
    if (name === null) return null;
    const id = zones.get(name);
    if (id === undefined) unknown.zones.add(raw);
    return id ?? null;
  };
  const lookup = <T>(cell: Row[string], table: Record<string, T>, misses: Set<string>): T | null => {
    const raw = text(cell);
    if (!raw) return null;
    const hit = table[raw.toLowerCase()];
    if (hit === undefined) misses.add(raw);
    return hit ?? null;
  };
  const idOf = (r: Row, tab: string) => {
    const id = text(r['ID']);
    if (!id) throw new Error(`A ${tab} row has no ID: ${JSON.stringify(r)}`);
    return id;
  };

  const plantings = input.plantings.map((r): PlannedPlanting => {
    const id = idOf(r, 'Plantings');
    const status = text(r['Status']).toLowerCase();
    if (status && !status.startsWith('growing') && status !== 'finished') unknown.statuses.add(text(r['Status']));
    const saplings = num(r['Saplings']);
    const photo = appSheetImagePath(r['Photo']);
    return {
      appSheetId: id,
      clientId: `appsheet:planting:${id}`,
      cropName: cropNameFor(r['Crop'], cropsById),
      zoneId: zoneFor(r['Location']),
      sowDate: parseDate(r['Sow Date']),
      method: lookup(r['Method'], METHODS, unknown.methods),
      status: status.startsWith('growing') ? 'GROWING' : status === 'finished' ? 'FINISHED' : null,
      seedKg: num(r['Seed Qty (kg)']),
      saplings: saplings === null ? null : Math.round(saplings),
      notes: text(r['Notes']) || null,
      photos: photo ? [{ path: photo }] : [],
    };
  });

  const treeIds = new Map<string, string>();
  const trees = input.trees.map((r): PlannedTree => {
    const id = idOf(r, 'Trees');
    const clientId = `appsheet:tree:${id}`;
    treeIds.set(id, clientId);
    const tagged = text(r['Tagged Date'] ?? null);
    return {
      clientId,
      tag: text(r['Tag']) || id,
      cropName: cropNameFor(r['Crop'], cropsById),
      zoneId: zoneFor(r['Zone']),
      taggedDate: tagged ? parseDate(r['Tagged Date']) : null,
      health: lookup(r['Status'], HEALTH, unknown.health),
      notes: text(r['Notes']) || null,
    };
  });

  const checks = input.progress.map((r): PlannedCheck => {
    const id = idOf(r, 'Progress');
    const treeClientId = treeIds.get(text(r['Tree']));
    if (!treeClientId) unknown.trees.add(text(r['Tree']));
    return {
      appSheetId: id,
      clientId: `appsheet:tree-check:${id}`,
      treeClientId: treeClientId ?? '',
      checkDate: parseDate(r['Date']),
      notes: text(r['Notes']) || null,
      photos: CHECK_PHOTOS.flatMap(([col, caption]) => {
        const path = appSheetImagePath(r[col]);
        return path ? [{ path, caption }] : [];
      }),
    };
  });

  return {
    plantings,
    trees,
    checks,
    unknown: {
      zones: [...unknown.zones],
      methods: [...unknown.methods],
      statuses: [...unknown.statuses],
      health: [...unknown.health],
      trees: [...unknown.trees],
    },
  };
}
