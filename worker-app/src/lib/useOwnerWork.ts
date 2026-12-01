import { useCallback, useEffect, useState } from 'react';
import type { WorkDraft } from '../components/WorkForm';
import { type ApiError, api } from './api';
import { newClientId } from './device';
import { buildPayload, type LastWork } from './draft';
import { readFailure, useRetryWhileOffline } from './offline';
import { uploadPhotos } from './outbox';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { ActivityType, ManagedWorker, Zone } from './types';

/**
 * Data for the owner's Add work screen: the farm's work types and fields,
 * its workers (for "who did it", when this person may see the team), and
 * the last entry for "Same as yesterday". Saved copies show at once. The
 * entry goes straight to the server, like the owner's other changes.
 */
export function useOwnerWork() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const seesTeam = farmCan(farm, 'team:read');
  const [catalog, setCatalog] = useSaved<{ activityTypes: ActivityType[]; zones: Zone[] } | null>(farmId ? `${KEYS.reads}.workCatalog.${farmId}` : null, null);
  const [workers, setWorkers] = useSaved<ManagedWorker[]>(farmId && seesTeam ? `${KEYS.reads}.workers.${farmId}` : null, []);
  const [last, setLast] = useSaved<LastWork | null>(farmId ? `${KEYS.reads}.lastWork.owner.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const t = await token();
      const [activityTypes, zones, team] = await Promise.all([api.activityTypes(t, farmId), api.zones(t, farmId), seesTeam ? api.workers(t, farmId) : null]);
      setCatalog({ activityTypes, zones });
      if (team) setWorkers(team);
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, seesTeam, setCatalog, setWorkers]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  /** Send the entry. Resolves to an error message, or null when it was saved. */
  const add = useCallback(
    async (d: WorkDraft, date: string, workerId: string | null): Promise<string | null> => {
      try {
        const t = await token();
        const photos = await uploadPhotos(t, d.photos, farmId);
        const payload = buildPayload({ clientId: newClientId(), date, lines: d.lines, note: d.note, location: null });
        await api.createActivity(t, { ...payload, ...(photos.length ? { photos } : {}), ...(workerId ? { workerId } : {}) }, farmId);
        if (d.lines.length) setLast({ date, lines: d.lines });
        return null;
      } catch (e) {
        return (e as ApiError).message;
      }
    },
    [token, farmId, setLast],
  );

  return { catalog, workers: workers.filter((w) => w.active), last, error, offline, refresh, add };
}
