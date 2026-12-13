import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { HarvestMonths } from './types';

/**
 * Best months per crop (Harvest → tap a crop): one answer for every crop
 * (`GET /v1/reports/harvest-months`), so tapping between crops needs no
 * more requests. Anyone who may see harvest totals (`field:read`).
 * Last time's copy shows at once and with no signal.
 */
export function useHarvestMonths() {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:read') ? farm.id : null;
  const [view, setView] = useSaved<HarvestMonths | null>(farmId ? `${KEYS.reads}.harvestMonths.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setView(await api.harvestMonths(await token(), farmId as string));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, setView]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farmId) await refresh();
    })();
  }, [farmId, refresh]);

  return { allowed: !!farmId, view: farmId ? view : null, error, offline, refresh };
}
