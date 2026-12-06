import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { AccessInput, ManagedWorker, PeopleList, WorkerInvite } from './types';

/**
 * Data and actions for the People screen (Owners only: setup:write).
 * Like Workers, changes go straight to the server for a clear answer.
 * Each action resolves to an error message, or null when it worked.
 */
export function usePeople() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  // Last time's list shows at once (and with no signal); the server's answer replaces it.
  const [people, setPeople] = useSaved<PeopleList | null>(farmId ? `${KEYS.reads}.people.${farmId}` : null, null);
  // Workers too, so a Gmail can be given to a worker here (People & roles → Worker).
  const [workers, setWorkers] = useSaved<ManagedWorker[] | null>(farmId ? `${KEYS.reads}.people-workers.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(
    async (t: string) => {
      const [p, w] = await Promise.all([api.people(t, farmId), api.workers(t, farmId)]);
      setPeople(p);
      setWorkers(w);
    },
    [farmId, setPeople, setWorkers],
  );

  const refresh = useCallback(async () => {
    try {
      await load(await token());
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, load]);

  const run = useCallback(
    async (action: (t: string) => Promise<unknown>): Promise<string | null> => {
      let t: string;
      try {
        t = await token();
        await action(t);
      } catch (e) {
        return (e as ApiError).message;
      }
      // The change is saved: a list that fails to reload must not report it as failed.
      try {
        await load(t);
      } catch {
        void refresh();
      }
      return null;
    },
    [token, load, refresh],
  );

  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return {
    people,
    workers,
    error,
    offline,
    refresh,
    invite: (email: string, access: AccessInput) => run((t) => api.invitePerson(t, farmId, email.trim(), access)),
    inviteWorker: (email: string, pick: WorkerInvite) => run((t) => api.inviteWorker(t, farmId, email.trim(), pick)),
    updateInvite: (id: string, access: AccessInput) => run((t) => api.updateInvite(t, farmId, id, access)),
    removeInvite: (id: string) => run((t) => api.removeInvite(t, farmId, id)),
    updatePerson: (id: string, access: AccessInput) => run((t) => api.updatePerson(t, farmId, id, access)),
    setWorkerRole: (id: string, access: AccessInput) => run((t) => api.setWorkerRole(t, farmId, id, access)),
    removePerson: (id: string) => run((t) => api.removePerson(t, farmId, id)),
  };
}

/** A loose email check before asking the server. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}
