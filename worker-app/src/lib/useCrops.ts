import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { saveThenReload } from './saveThenReload';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { CropInput, ManagedCrop } from './types';

/**
 * Data and actions for the owner's Crops screen. Like Workers, changes go
 * straight to the server (no outbox): they need a clear answer at once
 * ("already on the list"). Each action resolves to an error message, or
 * null when it worked; `remove` also says whether the crop was deleted or
 * hidden (it has records).
 */
export function useCrops() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  // Last time's list shows at once (and with no signal).
  // Its own key: the harvest screens keep the pickers' list (active crops only, no `active`) under `.crops.`.
  const [crops, setCrops] = useSaved<ManagedCrop[] | null>(farmId ? `${KEYS.reads}.allCrops.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setCrops(await api.allCrops(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, setCrops]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  /** Run a change, then reload the list. Resolves to an error message or null. */
  const run = useCallback(
    (action: (t: string) => Promise<unknown>): Promise<string | null> =>
      saveThenReload(token, action, async (t) => setCrops(await api.allCrops(t, farmId)), () => void refresh()),
    [token, farmId, setCrops, refresh],
  );

  const addCrop = useCallback((input: CropInput) => run((t) => api.addCrop(t, farmId, input)), [run, farmId]);
  const updateCrop = useCallback((id: string, input: CropInput) => run((t) => api.updateCrop(t, farmId, id, input)), [run, farmId]);
  const removeCrop = useCallback(
    async (id: string): Promise<{ error: string | null; removed?: 'deleted' | 'hidden' }> => {
      let removed: 'deleted' | 'hidden' | undefined;
      const error = await run(async (t) => {
        removed = (await api.removeCrop(t, farmId, id)).removed;
      });
      return { error, removed };
    },
    [run, farmId],
  );

  return { crops, error, offline, refresh, addCrop, updateCrop, removeCrop };
}
