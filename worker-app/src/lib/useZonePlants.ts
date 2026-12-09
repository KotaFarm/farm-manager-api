import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { PLANT_GROWTH, PLANT_LAYERS } from './farmKinds';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { ZonePlant } from './types';

/**
 * What was planted in the farm's zones (GET /zone-plants), one row per
 * species with plain facts. Read only. The copy from last time shows at once,
 * so the list works out in the forest with no signal.
 */
export function useZonePlants() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [plants, setPlants] = useSaved<ZonePlant[] | null>(farmId ? `${KEYS.reads}.zonePlants.${farmId}` : null, null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setPlants(await api.zonePlants(await token(), farmId));
      setOffline(false);
    } catch (e) {
      setOffline(readFailure(e).offline);
    }
  }, [token, farmId, setPlants]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return { plants, offline, refresh };
}

/** One planted zone: how many kinds and saplings, and when. */
export interface PlantedZone {
  id: string;
  name: string;
  description: string | null;
  kinds: number;
  saplings: number;
  plantedOn: string | null;
}

/** The zones that have plants, in the API's order, with their totals. */
export function plantedZones(plants: ZonePlant[]): PlantedZone[] {
  const zones = new Map<string, PlantedZone>();
  for (const p of plants) {
    const z = zones.get(p.zoneId) ?? { ...p.zone, kinds: 0, saplings: 0, plantedOn: null };
    z.kinds += 1;
    z.saplings += p.count ?? 0;
    if (p.plantedOn && (!z.plantedOn || p.plantedOn < z.plantedOn)) z.plantedOn = p.plantedOn;
    zones.set(p.zoneId, z);
  }
  return [...zones.values()];
}

/** "33 kinds · 1,416 saplings". */
export function plantedLine(z: Pick<PlantedZone, 'kinds' | 'saplings'>): string {
  return [`${z.kinds} ${z.kinds === 1 ? 'kind' : 'kinds'}`, z.saplings ? `${z.saplings.toLocaleString('en-IN')} saplings` : null]
    .filter(Boolean)
    .join(' · ');
}

/** Layers tallest first; plants with no layer (not identified yet) last. */
export function byLayer(plants: ZonePlant[]): { key: string; label: string; plants: ZonePlant[] }[] {
  const order = [...Object.keys(PLANT_LAYERS), ''];
  return order
    .map((key) => ({
      key,
      label: PLANT_LAYERS[key] ?? 'Not identified yet',
      plants: plants.filter((p) => (p.layer && PLANT_LAYERS[p.layer] ? p.layer : '') === key),
    }))
    .filter((g) => g.plants.length);
}

/** "Grows to about 10 m · grows fast". */
export function growthLine(p: Pick<ZonePlant, 'heightM' | 'growth'>): string | null {
  const growth = p.growth ? PLANT_GROWTH[p.growth] : null;
  return [p.heightM ? `Grows to about ${p.heightM} m` : null, growth ? `${growth} growing` : null].filter(Boolean).join(' · ') || null;
}
