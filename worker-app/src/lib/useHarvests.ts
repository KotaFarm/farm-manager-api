import { useCallback, useEffect, useState } from 'react';
import type { HarvestDraft } from '../components/HarvestForm';
import { api } from './api';
import { newClientId } from './device';
import { readFailure, useRetryWhileOffline } from './offline';
import { buildHarvestPayload, periodStart, type Period } from './harvest';
import { pendingHarvestDeletes, saveOwnerEntry } from './ownerOutbox';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { Crop, HarvestReport, HarvestView } from './types';

/**
 * Data and actions for the owner's Harvests screens. Adds and deletes are
 * saved on the phone first and sent when there is signal (`ownerOutbox.ts`),
 * so they never wait on the network. Each action resolves to an error
 * message, or null when it worked. Pass autoLoad = false when the screen
 * loads on focus itself.
 */
export function useHarvests(period: Period = 'month', autoLoad = true) {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const showTotals = farmCan(farm, 'field:read');
  // Last time's lists show at once (and with no signal); the server's answer replaces them.
  const scope = farmId ? `${farmId}.${period}` : null;
  const [report, setReport] = useSaved<HarvestReport | null>(scope && showTotals ? `${KEYS.reads}.harvestTotals.${scope}` : null, null);
  const [recent, setRecent] = useSaved<HarvestView[] | null>(farmId ? `${KEYS.reads}.harvests.${farmId}` : null, null);
  const [crops, setCrops] = useSaved<Crop[] | null>(farmId ? `${KEYS.reads}.crops.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const t = await token();
      const [r, list, cropList] = await Promise.all([
        // Totals are a report: only for people who may see reports.
        showTotals ? api.harvestReport(t, farmId, 'crop', periodStart(period)) : null,
        api.recentHarvests(t, 30, farmId),
        api.crops(t, farmId),
      ]);
      // A delete still waiting for signal stays hidden.
      const deleted = await pendingHarvestDeletes(farmId);
      setReport(r);
      setRecent(list.filter((h) => !deleted.has(h.id)));
      setCrops(cropList);
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, period, showTotals, setReport, setRecent, setCrops]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm && autoLoad) await refresh();
    })();
  }, [farm, autoLoad, refresh]);

  /** Saved on the phone first and sent when there is signal (`ownerOutbox.ts`). */
  const add = useCallback(
    (d: HarvestDraft) => {
      const payload = buildHarvestPayload({
        clientId: newClientId(), date: d.date, cropId: d.cropId, kg: d.kg, grade: d.grade, note: d.note,
      });
      return saveOwnerEntry(token, farmId, { kind: 'harvest', payload, photos: d.photos, label: `${d.kg} kg` });
    },
    [token, farmId],
  );

  /** Hidden at once; the delete is sent now or when there is signal. */
  const remove = useCallback(
    async (id: string) => {
      const error = await saveOwnerEntry(token, farmId, {
        kind: 'delete-harvest', id, payload: { clientId: newClientId() }, photos: [],
      });
      if (!error && recent) setRecent(recent.filter((h) => h.id !== id));
      return error;
    },
    [token, farmId, recent, setRecent],
  );

  return { report, recent, crops, error, offline, refresh, add, remove };
}
