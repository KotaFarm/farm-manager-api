import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { useOwner } from './owner';
import type { JoinCode, ManagedWorker, Permission, WorkerPatch } from './types';

/**
 * Data and actions for the owner's Workers screen. Owner changes go
 * straight to the server (no outbox): they need a connection, and a
 * clear yes/no answer (e.g. "name already taken") right away.
 * Each action resolves to an error message, or null when it worked.
 */
export function useWorkers() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [workers, setWorkers] = useState<ManagedWorker[] | null>(null);
  const [joinCode, setJoinCode] = useState<JoinCode | null>(null);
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
      const [list, code] = await Promise.all([api.workers(t, farmId), api.joinCode(t, farmId)]);
      setWorkers(list);
      setJoinCode(code);
    });
    setError(message);
  }, [run, farmId]);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  const addWorker = useCallback(
    (name: string, pin: string, permissions?: Permission[]) =>
      run(async (t) => {
        await api.addWorker(t, farmId, name.trim(), pin, permissions);
        setWorkers(await api.workers(t, farmId));
      }),
    [run, farmId],
  );

  const updateWorker = useCallback(
    (id: string, patch: WorkerPatch) =>
      run(async (t) => {
        await api.updateWorker(t, farmId, id, patch);
        setWorkers(await api.workers(t, farmId));
      }),
    [run, farmId],
  );

  const newJoinCode = useCallback(
    () =>
      run(async (t) => {
        setJoinCode(await api.newJoinCode(t, farmId));
      }),
    [run, farmId],
  );

  return { workers, joinCode, error, refresh, addWorker, updateWorker, newJoinCode };
}

/** 4–6 digits, same rule as the API. */
export function validPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}
