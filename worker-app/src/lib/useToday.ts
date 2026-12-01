import { useEffect, useState } from 'react';
import { api } from './api';
import { periodStart } from './harvest';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS, load, save } from './storage';

/** This month's harvest and labour totals for the owner's Today tab. */
export interface TodayNumbers {
  harvestKg: number;
  hours: number;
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
  const allowed = farmCan(farm, 'reports:read');
  const [numbers, setNumbers] = useState<TodayNumbers | null>(null);

  useEffect(() => {
    if (!farmId || !allowed) return;
    const key = `${KEYS.today}.${farmId}`;
    void (async () => {
      const saved = await load<TodayNumbers>(key);
      if (saved) setNumbers(saved);
      try {
        const t = await token();
        const from = periodStart('month');
        const [harvest, labour] = await Promise.all([api.harvestReport(t, farmId, 'crop', from), api.labourReport(t, farmId, 'worker', from)]);
        const fresh = { harvestKg: harvest.totals.weightKg, hours: labour.totals.labourHours };
        await save(key, fresh);
        setNumbers(fresh);
      } catch {
        // No signal or the server said no: keep showing the saved copy.
      }
    })();
  }, [farmId, allowed, token]);

  return allowed ? numbers : null;
}
