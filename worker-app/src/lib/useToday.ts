import { useEffect, useState } from 'react';
import { api } from './api';
import { periodStart } from './harvest';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS, load, save } from './storage';
import { todayISO } from './draft';
import { todayWork, type TodayWork } from './todayWork';

/** This month's harvest and labour totals for the owner's Today tab, and who worked today. */
export interface TodayNumbers {
  harvestKg: number;
  hours: number;
  /** Today's work by person. Saved copies from before this existed have none. */
  day?: TodayWork;
}

/**
 * Harvest kg and hours worked this month, for people who may see reports.
 * Shows the copy saved on the phone at once, then asks the server for
 * both in one go (Promise.all) and saves the answer. With no signal the
 * saved copy simply stays: nothing waits on the network.
 */
export function useToday(): TodayNumbers | null {
  const { farm, token } = useOwner();
  const farmId = farm?.id;
  // Everyone who sees the field also sees the workers list (lib/permissions.ts).
  const allowed = farmCan(farm, 'field:read');
  const [numbers, setNumbers] = useState<TodayNumbers | null>(null);

  useEffect(() => {
    if (!farmId || !allowed) return;
    const key = `${KEYS.today}.${farmId}`;
    void (async () => {
      const today = todayISO();
      const saved = await load<TodayNumbers>(key);
      // Yesterday's "who worked today" is not today's.
      if (saved) setNumbers(saved.day && saved.day.date !== today ? { harvestKg: saved.harvestKg, hours: saved.hours } : saved);
      try {
        const t = await token();
        const from = periodStart('month');
        const [harvest, labour, dayLabour, dayHarvest, workers] = await Promise.all([
          api.harvestReport(t, farmId, 'crop', from),
          api.labourReport(t, farmId, 'worker', from),
          api.labourReport(t, farmId, 'worker', today),
          api.harvestReport(t, farmId, 'worker', today),
          api.workers(t, farmId),
        ]);
        const fresh = {
          harvestKg: harvest.totals.weightKg,
          hours: labour.totals.labourHours,
          day: todayWork(today, dayLabour, dayHarvest, workers),
        };
        await save(key, fresh);
        setNumbers(fresh);
      } catch {
        // No signal or the server said no: keep showing the saved copy.
      }
    })();
  }, [farmId, allowed, token]);

  return allowed ? numbers : null;
}
