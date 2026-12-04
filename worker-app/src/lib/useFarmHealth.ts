import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { FarmHealthView } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-30" (a Monday) → "30 Nov – 6 Dec". */
export function weekLabel(weekStart: string): string {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const day = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return `${day(start)} – ${day(end)}`;
}

/**
 * The weekly farm health report (More → Reports → Farm health). No week =
 * the latest one. Last time's copy shows at once and with no signal.
 */
export function useFarmHealth(week: string | null) {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [view, setView] = useSaved<FarmHealthView | null>(
    farmId ? `${KEYS.reads}.health.${farmId}.${week ?? 'latest'}` : null,
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setView(await api.farmHealth(await token(), farmId, week ?? undefined));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, week, setView]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return { view, error, offline, refresh };
}
