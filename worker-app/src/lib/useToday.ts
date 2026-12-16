import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { whileOpen } from './liveRefresh';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS, load, save } from './storage';
import { todayISO } from './draft';
import type { PhotoFeedItem, PlantingChecks, TasksAnswer, TodayUpdate, TodayWork } from './types';

/** What the owner's Today tab shows besides the records copy (`GET /today`). */
export interface TodayNumbers {
  /** This month's harvest kg and hours worked (null for a role without hours). */
  harvestKg: number;
  hours: number | null;
  /** Today's work by person. Saved copies from before this existed have none. */
  day?: TodayWork;
  /** Tasks for the card (null: not for this person); missing in older saved copies. */
  tasks?: TasksAnswer | null;
  /** The latest photos. */
  photos?: PhotoFeedItem[];
  /** Planting checks (null: not for this person); missing in older saved copies. */
  plantings?: PlantingChecks | null;
  /** "Latest updates", newest first; missing in older saved copies and from older APIs. */
  updates?: TodayUpdate[];
}

/**
 * Today's numbers, tasks and latest photos in one request (`GET /today`).
 * Shows the copy saved on the phone at once, then asks the server and saves
 * the answer. With no signal the saved copy stays and it tries again every
 * 20 s: nothing waits on the network. A saved "who worked today" from
 * another day is not shown.
 */
export function useToday(): TodayNumbers | null {
  const { farm, token } = useOwner();
  const farmId = farm?.id;
  const allowed = farmCan(farm, 'field:read');
  const [numbers, setNumbers] = useState<TodayNumbers | null>(null);
  const [offline, setOffline] = useState(false);

  // Only called once the farm is known and allowed (the effect below checks).
  const refresh = useCallback(async () => {
    const id = farmId as string;
    try {
      const a = await api.today(await token(), id);
      const fresh: TodayNumbers = {
        harvestKg: a.month.harvestKg,
        hours: a.month.hours,
        day: { date: a.date, ...a.day },
        tasks: a.tasks,
        photos: a.photos,
        plantings: a.plantings ?? null,
        updates: a.updates ?? [],
      };
      await save(`${KEYS.today}.${id}`, fresh);
      setNumbers(fresh);
      setOffline(false);
    } catch (e) {
      // No signal or the server said no: keep showing the saved copy.
      setOffline(readFailure(e).offline);
    }
  }, [farmId, token]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    if (!farmId || !allowed) return;
    void (async () => {
      const saved = await load<TodayNumbers>(`${KEYS.today}.${farmId}`);
      // Yesterday's "who worked today" is not today's.
      if (saved) setNumbers(saved.day && saved.day.date !== todayISO() ? { ...saved, day: undefined } : saved);
      await refresh();
    })();
    return whileOpen(refresh);
  }, [farmId, allowed, refresh]);

  return allowed ? numbers : null;
}
