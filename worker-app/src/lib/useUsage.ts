import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { UsageSummary } from './types';

/** App use for the last 30 days (People → App use, Owners). Last time's copy shows at once and with no signal. */
export function useUsage() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [summary, setSummary] = useSaved<UsageSummary | null>(farmId ? `${KEYS.reads}.usage.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setSummary(await api.usageSummary(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, setSummary]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return { summary, error, offline, refresh };
}
