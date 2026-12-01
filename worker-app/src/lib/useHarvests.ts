import { useCallback, useEffect, useState } from 'react';
import type { HarvestDraft } from '../components/HarvestForm';
import { ApiError, api } from './api';
import { newClientId } from './device';
import { buildHarvestPayload, periodStart, type Period } from './harvest';
import { uploadPhotos } from './outbox';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import type { Crop, HarvestReport, HarvestView } from './types';

/**
 * Data and actions for the owner's Harvests screens. Owner changes go
 * straight to the server (no outbox), like the Workers screen. Each action
 * resolves to an error message, or null when it worked. Pass
 * autoLoad = false when the screen loads on focus itself.
 */
export function useHarvests(period: Period = 'month', autoLoad = true) {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const showTotals = farmCan(farm, 'reports');
  const [report, setReport] = useState<HarvestReport | null>(null);
  const [recent, setRecent] = useState<HarvestView[] | null>(null);
  const [crops, setCrops] = useState<Crop[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (action: (t: string) => Promise<void>): Promise<string | null> => {
      try {
        await action(await token());
        return null;
      } catch (e) {
        return (e as ApiError).message;
      }
    },
    [token],
  );

  const refresh = useCallback(async () => {
    const message = await run(async (t) => {
      const [r, list, cropList] = await Promise.all([
        // Totals are a report: only for people who may see reports.
        showTotals ? api.harvestReport(t, farmId, 'crop', periodStart(period)) : null,
        api.recentHarvests(t, 30, farmId),
        api.crops(t, farmId),
      ]);
      setReport(r);
      setRecent(list);
      setCrops(cropList);
    });
    setError(message);
  }, [run, farmId, period, showTotals]);

  useEffect(() => {
    void (async () => {
      if (farm && autoLoad) await refresh();
    })();
  }, [farm, autoLoad, refresh]);

  const add = useCallback(
    (d: HarvestDraft) =>
      run(async (t) => {
        const photos = await uploadPhotos(t, d.photos, farmId);
        const payload = buildHarvestPayload({
          clientId: newClientId(), date: d.date, cropId: d.cropId, kg: d.kg, grade: d.grade, note: d.note,
        });
        await api.createHarvest(t, { ...payload, ...(photos.length ? { photos } : {}) }, farmId);
      }),
    [run, farmId],
  );

  const remove = useCallback(
    (id: string) =>
      run(async (t) => {
        await api.deleteHarvest(t, farmId, id);
        await refresh();
      }),
    [run, farmId, refresh],
  );

  return { report, recent, crops, error, refresh, add, remove };
}
