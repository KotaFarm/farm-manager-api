import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { FarmReviewView } from './types';

/**
 * The latest monthly farm review (More → Reports → Farm review, and its row
 * on Today), for Owners and Managers only (`allowed`; the API checks too).
 * Last time's copy shows at once and with no signal.
 */
export function useFarmReview() {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:write') ? farm.id : null;
  const [view, setView] = useSaved<FarmReviewView | null>(farmId ? `${KEYS.reads}.farmReview.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setView(await api.farmReview(await token(), farmId as string));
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

  return {
    allowed: !!farmId,
    view: farmId ? view : null,
    error,
    offline,
    refresh,
  };
}

/** Which review this phone last opened, so Today's row shows only a new one. */
export function useReviewSeen(farmId: string | undefined) {
  return useSaved<string | null>(farmId ? `${KEYS.reads}.farmReviewSeen.${farmId}` : null, null);
}
