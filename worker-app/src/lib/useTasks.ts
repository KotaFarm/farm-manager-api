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

/** Tasks marked done on this phone that the server hasn't heard about yet, by task id. */
export async function pendingTaskDones(farmId: string): Promise<Map<string, PendingTaskDone>> {
  const waiting = await listPending(ownerMark(farmId));
  return new Map(waiting.filter((e): e is PendingTaskDone => e.kind === 'task-done').map((e) => [e.id, e]));
}

/** The server's tasks with what waits on this phone applied (done at once, marked waiting). */
export function withPending(tasks: TaskView[], pending: Map<string, PendingTaskDone>): TaskItem[] {
  return tasks.map((t) => {
    const p = pending.get(t.id);
    if (!p || t.done) return t;
    return { ...t, done: true, doneOn: p.payload.doneOn, doneNote: p.payload.note ?? null, waiting: true };
  });
}

/** Open first (due soonest, then newest), then done (latest first). */
export function sortTasks(tasks: TaskItem[]): TaskItem[] {
  const due = (t: TaskItem) => t.dueOn ?? '9999';
  return [...tasks].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.doneOn ?? '').localeCompare(a.doneOn ?? '') || b.createdAt.localeCompare(a.createdAt);
    return due(a).localeCompare(due(b)) || b.createdAt.localeCompare(a.createdAt);
  });
}

/**
 * Tasks on Today. Owners (`setup:write`) see and write every task; people
 * who add field work see the ones given to them and mark them done. Last
 * time's copy shows at once and with no signal. Writing and changing a task
 * goes straight to the API (the Owner gets the answer at once); marking one
 * done goes through the outbox, so it works in the field with no signal.
 */
export function useTasks() {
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

  useEffect(() => {
    void (async () => {
      if (on) await refresh();
    })();
  }, [on, refresh]);

  // Not an Owner (or an Owner viewing as a Manager): only the tasks given to them.
  const tasks = useMemo(() => {
    const list = withPending(answer?.data ?? [], pending);
    return sortTasks(assigns ? list : list.filter((t) => t.mine));
  }, [answer, pending, assigns]);

  /** Owners: write, change (`reopen: true` opens a done one again) or delete. Resolves to an error message, or null. */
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
