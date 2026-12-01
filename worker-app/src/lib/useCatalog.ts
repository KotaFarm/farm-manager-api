import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { KEYS, load, save } from './storage';
import type { Catalog } from './types';

/**
 * Zones and activity types. Shows the copy saved on the phone straight
 * away, then refreshes from the server when there's signal.
 */
export function useCatalog(token: string | undefined) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const [zones, activityTypes] = await Promise.all([api.zones(token), api.activityTypes(token)]);
      const fresh = { zones, activityTypes };
      setCatalog(fresh);
      setError(null);
      await save(KEYS.catalog, fresh);
    } catch (e) {
      setError((e as ApiError).message);
    }
  }, [token]);

  useEffect(() => {
    void (async () => {
      const cached = await load<Catalog>(KEYS.catalog);
      if (cached) setCatalog((current) => current ?? cached);
      await refresh();
    })();
  }, [refresh]);

  return { catalog, error, refresh };
}
