import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { saveThenReload } from './saveThenReload';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { canSeeFarmCode } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { JoinCode, ManagedWorker, Permission, WorkerPatch } from './types';

/**
 * Data and actions for the owner's Workers screen. Owner changes go
 * straight to the server (no outbox): they need a connection, and a
 * clear yes/no answer (e.g. "name already taken") right away.
 * Each action resolves to an error message, or null when it worked.
 */
export function useWorkers() {
  const { farm, token } = useOwner();
  const seesCode = canSeeFarmCode(farm);
  const farmId = farm?.id as string;
  // Last time's list shows at once (and with no signal). The farm code is not kept on the phone.
  const [workers, setWorkers] = useSaved<ManagedWorker[] | null>(farmId ? `${KEYS.reads}.workers.${farmId}` : null, null);
  const [joinCode, setJoinCode] = useState<JoinCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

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
    try {
      const t = await token();
      const [list, code] = await Promise.all([api.workers(t, farmId), seesCode ? api.joinCode(t, farmId) : null]);
      setWorkers(list);
      setJoinCode(code);
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, seesCode, setWorkers]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  const addWorker = useCallback(
    (name: string, pin: string, permissions?: Permission[], email?: string) =>
      saveThenReload(
        token,
        (t) => api.addWorker(t, farmId, name.trim(), pin, permissions, email?.trim() || undefined),
        async (t) => setWorkers(await api.workers(t, farmId)),
        () => void refresh(),
      ),
    [token, farmId, setWorkers, refresh],
  );

  const updateWorker = useCallback(
    (id: string, patch: WorkerPatch) =>
      saveThenReload(
        token,
        (t) => api.updateWorker(t, farmId, id, patch),
        async (t) => setWorkers(await api.workers(t, farmId)),
        () => void refresh(),
      ),
    [token, farmId, setWorkers, refresh],
  );

  const newJoinCode = useCallback(
    () =>
      run(async (t) => {
        setJoinCode(await api.newJoinCode(t, farmId));
      }),
    [run, farmId],
  );

  return { workers, joinCode, error, offline, refresh, addWorker, updateWorker, newJoinCode };
}

/** 4–6 digits, same rule as the API. */
/** New PINs are 6 digits (old 4-digit PINs still sign in until replaced). */
export function validPin(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}
