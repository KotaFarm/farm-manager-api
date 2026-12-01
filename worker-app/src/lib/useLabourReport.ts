import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { periodStart, type Period } from './harvest';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { LabourGroup, LabourReport } from './types';

/** Ways the owner can split labour hours, in English · Hindi. */
export const LABOUR_GROUPS: { value: LabourGroup; en: string; hi: string }[] = [
  { value: 'worker', en: 'Worker', hi: 'कर्मचारी' },
  { value: 'activityType', en: 'Work', hi: 'काम' },
  { value: 'zone', en: 'Field', hi: 'खेत' },
  { value: 'month', en: 'Month', hi: 'महीना' },
];

/** "12.5" hours → "12.5 h". */
export function formatHours(h: number): string {
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

/** The owner's labour report for a period, split one way. Reloads when either changes. */
export function useLabourReport(groupBy: LabourGroup, period: Period) {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  // Last time's report shows at once (and with no signal); the server's answer replaces it.
  const [report, setReport] = useSaved<LabourReport | null>(
    farmId ? `${KEYS.reads}.labour.${farmId}.${groupBy}.${period}` : null,
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setReport(await api.labourReport(await token(), farmId, groupBy, periodStart(period)));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, groupBy, period, setReport]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return { report, error, offline, refresh };
}
