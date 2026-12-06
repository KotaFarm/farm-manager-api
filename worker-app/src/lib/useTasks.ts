import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { newClientId } from './device';
import { readFailure, useRetryWhileOffline } from './offline';
import { listPending, ownerMark, type PendingPhoto, type PendingTaskDone } from './outbox';
import { saveOwnerEntry } from './ownerOutbox';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { TaskInput, TasksAnswer, TaskView } from './types';

/** A task as the card shows it: `waiting` while a "done" saved on this phone hasn't reached the server. */
export type TaskItem = TaskView & { waiting?: boolean };

/**
 * Tasks marked done on this phone that the server hasn't heard about yet, by
 * task id. A "done" the server refused (stuck) isn't waiting any more: the
 * task shows as the server has it, and Today lists the refusal.
 */
export async function pendingTaskDones(farmId: string): Promise<Map<string, PendingTaskDone>> {
  const waiting = await listPending(ownerMark(farmId));
  return new Map(waiting.filter((e): e is PendingTaskDone => e.kind === 'task-done' && !e.stuck).map((e) => [e.id, e]));
}

/** The server's tasks with what waits on this phone applied (done at once, marked waiting). */
export function withPending(tasks: TaskView[], pending: Map<string, PendingTaskDone>): TaskItem[] {
  return tasks.map((t) => {
    const p = pending.get(t.id);
    if (!p || t.done) return t;
    return { ...t, done: true, overdue: false, doneOn: p.payload.doneOn, doneNote: p.payload.note ?? null, waiting: true };
  });
}

/**
 * Tasks on Today. The API decides who sees what, the order, what is
 * overdue and who may finish a task; this only shows it and adds what
 * waits on this phone. Owners (`setup:write`) see and write every task; people
 * who add field work see the ones given to them and mark them done. Last
 * time's copy shows at once and with no signal. Anyone here may write a task
 * for themselves (the API makes it theirs and says `canChange`). Writing and changing a task
 * goes straight to the API (the Owner gets the answer at once); marking one
 * done goes through the outbox, so it works in the field with no signal.
 * `seed`: tasks that came with Today's one request (`GET /today`); then this
 * doesn't ask on its own when it opens, only after a change.
 */
export function useTasks(seed?: TasksAnswer | null) {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const on = !!farm && farmCan(farm, 'field:write');
  const assigns = !!farm && farmCan(farm, 'setup:write');
  const [answer, setAnswer] = useSaved<TasksAnswer | null>(on ? `${KEYS.reads}.tasks.${farmId}` : null, null);
  const [pending, setPending] = useState<Map<string, PendingTaskDone>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    setPending(await pendingTaskDones(farmId));
    try {
      setAnswer(await api.tasks(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
    setPending(await pendingTaskDones(farmId));
  }, [token, farmId, setAnswer]);
  useRetryWhileOffline(offline || pending.size > 0, refresh);

  const seeded = seed !== undefined;
  useEffect(() => {
    void (async () => {
      if (on && !seeded) await refresh();
    })();
  }, [on, seeded, refresh]);

  useEffect(() => {
    if (!on || !seed) return;
    setAnswer(seed);
    void pendingTaskDones(farmId).then(setPending);
  }, [on, seed, farmId, setAnswer]);

  // Not an Owner (or an Owner viewing as a Manager): only the tasks given to them.
  const tasks = useMemo(() => {
    const list = withPending(answer?.data ?? [], pending);
    return assigns ? list : list.filter((t) => t.mine);
  }, [answer, pending, assigns]);

  /** Write (Owners: for anyone; others: for themselves), change (`reopen: true` opens a done one again) or delete. Resolves to an error message, or null. */
  const save = useCallback(
    async (id: string | null, input: TaskInput): Promise<string | null> => {
      try {
        const t = await token();
        if (id) await api.updateTask(t, farmId, id, input);
        else await api.addTask(t, farmId, { ...input, clientId: newClientId() });
      } catch (e) {
        return (e as Error).message;
      }
      await refresh();
      return null;
    },
    [token, farmId, refresh],
  );

  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      try {
        await api.deleteTask(await token(), farmId, id);
      } catch (e) {
        return (e as Error).message;
      }
      await refresh();
      return null;
    },
    [token, farmId, refresh],
  );

  /** Mark done: saved on the phone first, sent now or when there is signal. Resolves to an error only if refused at once. */
  const complete = useCallback(
    async (task: TaskView, done: { doneOn: string; note: string; photos: PendingPhoto[] }): Promise<string | null> => {
      const note = done.note.trim();
      const error = await saveOwnerEntry(token, farmId, {
        kind: 'task-done',
        id: task.id,
        label: task.title,
        payload: { clientId: newClientId(), doneOn: done.doneOn, ...(note ? { note } : {}) },
        photos: done.photos,
      });
      await refresh();
      return error;
    },
    [token, farmId, refresh],
  );

  return { on, assigns, tasks, assignees: assigns ? (answer?.assignees ?? []) : [], loaded: answer !== null, error, offline, refresh, save, remove, complete };
}
