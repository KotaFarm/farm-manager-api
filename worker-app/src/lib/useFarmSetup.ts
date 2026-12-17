import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { saveThenReload } from './saveThenReload';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type {
  ActivityTypeInput,
  AssetInput,
  FarmAsset,
  FarmProfile,
  FarmProfileInput,
  ManagedActivityType,
  ManagedZone,
  ZoneInput,
} from './types';

interface SetupData {
  profile: FarmProfile;
  zones: ManagedZone[];
  types: ManagedActivityType[];
  /** Missing in copies saved by older app versions. */
  assets?: FarmAsset[];
}

/**
 * Data and actions for the Owner's Farm profile, Zones, Infrastructure and
 * Work types screens (More → Farm setup). Like Crops, changes go straight to the
 * server: they need a clear answer at once ("already on the list"). Each
 * action resolves to an error message, or null when it worked, then reloads.
 */
export function useFarmSetup() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  // Last time's copy shows at once (and with no signal).
  const [data, setData] = useSaved<SetupData | null>(farmId ? `${KEYS.reads}.setup.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(
    async (t: string) => {
      const [profile, zones, types, assets] = await Promise.all([
        api.farmProfile(t, farmId),
        api.allZones(t, farmId),
        api.allActivityTypes(t, farmId),
        api.allAssets(t, farmId),
      ]);
      setData({ profile, zones, types, assets });
    },
    [farmId, setData],
  );

  const refresh = useCallback(async () => {
    try {
      await load(await token());
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, load]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  /** Run a change, then reload. Resolves to an error message or null. */
  const run = useCallback(
    (action: (t: string) => Promise<unknown>): Promise<string | null> =>
      saveThenReload(token, action, load, () => void refresh()),
    [token, load, refresh],
  );

  const saveProfile = useCallback(
    (input: FarmProfileInput) => run((t) => api.updateFarmProfile(t, farmId, input)),
    [run, farmId],
  );
  const addZone = useCallback((input: ZoneInput) => run((t) => api.addZone(t, farmId, input)), [run, farmId]);
  const updateZone = useCallback(
    (id: string, input: ZoneInput) => run((t) => api.updateZone(t, farmId, id, input)),
    [run, farmId],
  );
  const fillZoneHindi = useCallback(() => run((t) => api.fillZoneHindi(t, farmId)), [run, farmId]);
  const addType = useCallback((input: ActivityTypeInput) => run((t) => api.addActivityType(t, farmId, input)), [run, farmId]);
  const updateType = useCallback(
    (id: string, input: ActivityTypeInput) => run((t) => api.updateActivityType(t, farmId, id, input)),
    [run, farmId],
  );

  const addAsset = useCallback((input: AssetInput) => run((t) => api.addAsset(t, farmId, input)), [run, farmId]);
  const updateAsset = useCallback(
    (id: string, input: AssetInput) => run((t) => api.updateAsset(t, farmId, id, input)),
    [run, farmId],
  );

  return {
    profile: data?.profile ?? null,
    assets: data ? (data.assets ?? null) : null,
    zones: data?.zones ?? null,
    types: data?.types ?? null,
    error,
    offline,
    refresh,
    saveProfile,
    addZone,
    fillZoneHindi,
    updateZone,
    addType,
    updateType,
    addAsset,
    updateAsset,
  };
}

/** "2.5 acres" / "1 hectare" / "" (no area). */
export function areaText(area: number | null | undefined, unit: string | null | undefined): string {
  if (area == null) return '';
  const u = unit === 'hectare' ? 'hectare' : 'acre';
  return `${area} ${u}${area === 1 ? '' : 's'}`;
}

/** A typed area ("2.5", "2,5", "") → a number, null when blank, or undefined when not a number. */
export function parseArea(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** One name per line or comma → a clean list (blanks and repeats dropped). */
export function splitNames(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}
