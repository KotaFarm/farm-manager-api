import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS, load } from './storage';
import { useSaved } from './useSaved';
import type { FarmReviewView } from './types';

/** A screen opening asks for the review again at most this often (ms): it is written once a month. */
export const REVIEW_KEEP_MS = 60 * 60_000;
/** When this phone last got each farm's review (since the app started). */
export const reviewGotAt = new Map<string, number>();

/**
 * The latest monthly farm review (More → Reports → Farm review, and its row
 * on Today), for Owners and Managers only (`allowed`; the API checks too).
 * Last time's copy shows at once and with no signal. Today, More and
 * the review itself all open with it, so an opening within an hour of the
 * last answer uses the copy; `refresh` always asks.
 */
export function useFarmReview() {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:write') ? farm.id : null;
  const key = farmId ? `${KEYS.reads}.farmReview.${farmId}` : null;
  const [view, setView] = useSaved<FarmReviewView | null>(key, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setView(await api.farmReview(await token(), farmId as string));
      reviewGotAt.set(farmId as string, Date.now());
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
      if (!key) return;
      const recent = Date.now() - (reviewGotAt.get(farmId as string) ?? 0) < REVIEW_KEEP_MS;
      if (recent && (await load(key))) return;
      await refresh();
    })();
  }, [farmId, key, refresh]);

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
