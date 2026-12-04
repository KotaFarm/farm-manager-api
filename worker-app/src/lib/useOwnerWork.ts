import { useCallback, useEffect, useState } from 'react';
import type { WorkDraft } from '../components/WorkForm';
import { api } from './api';
import { newClientId } from './device';
import { buildPayload, type LastWork } from './draft';
import { readFailure, useRetryWhileOffline } from './offline';
import { saveOwnerEntry } from './ownerOutbox';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { ActivityType, ManagedWorker, Zone } from './types';

/**
 * Data for the owner's Add work screen: the farm's work types and fields,
 * its workers (for "who did it"; everyone who adds work sees workers), and
 * the last entry for "Same as yesterday". Saved copies show at once. The
 * entry is saved on the phone first (`ownerOutbox.ts`), so it works offline.
 */
export function useOwnerWork() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [catalog, setCatalog] = useSaved<{ activityTypes: ActivityType[]; zones: Zone[] } | null>(farmId ? `${KEYS.reads}.workCatalog.${farmId}` : null, null);
  const [workers, setWorkers] = useSaved<ManagedWorker[]>(farmId ? `${KEYS.reads}.workers.${farmId}` : null, []);
  const [last, setLast] = useSaved<LastWork | null>(farmId ? `${KEYS.reads}.lastWork.owner.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const t = await token();
      const [activityTypes, zones, team] = await Promise.all([api.activityTypes(t, farmId), api.zones(t, farmId), api.workers(t, farmId)]);
      setCatalog({ activityTypes, zones });
      setWorkers(team);
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, setCatalog, setWorkers]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  /**
   * Save the entry on the phone and send it (now, or when there is signal).
   * `by`: a worker's id, `{ otherWorker }` for a temporary hire, or null (the owner's own).
   * Resolves to an error message only when the server refused it.
   */
  const add = useCallback(
    async (d: WorkDraft, date: string, by: string | { otherWorker: string } | null): Promise<string | null> => {
      const payload = buildPayload({ clientId: newClientId(), date, lines: d.lines, note: d.note, location: null });
      const error = await saveOwnerEntry(token, farmId, {
        kind: 'activity',
        payload: { ...payload, ...(typeof by === 'string' ? { workerId: by } : by ?? {}) },
        photos: d.photos,
        ...(d.label ? { label: d.label } : {}),
      });
      if (!error && d.lines.length) setLast({ date, lines: d.lines });
      return error;
    },
    [token, farmId, setLast],
  );

  return { catalog, workers: workers.filter((w) => w.active), last, error, offline, refresh, add };
}
