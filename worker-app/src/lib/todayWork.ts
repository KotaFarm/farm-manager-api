import { round2 } from './draft';
import type { HarvestReport, LabourReport, ManagedWorker } from './types';

/** Who worked on the farm today, for the owner's Today tab. */
export interface TodayWork {
  /** YYYY-MM-DD the numbers are for (a saved copy from another day is not shown). */
  date: string;
  hours: number;
  kg: number;
  /** Everyone with an entry today, most hours first. */
  people: { key: string; name: string; hours: number; kg: number }[];
  /** Active workers with nothing recorded yet today (empty when the list isn't visible to this person). */
  missing: string[];
}

/** Put today's labour and harvest (both grouped by worker) together, and see who hasn't recorded anything. */
export function todayWork(date: string, labour: LabourReport, harvest: HarvestReport, workers: ManagedWorker[] | null): TodayWork {
  const people = new Map<string, { key: string; name: string; hours: number; kg: number }>();
  const person = (key: string, name: string) => {
    const p = people.get(key) ?? { key, name, hours: 0, kg: 0 };
    people.set(key, p);
    return p;
  };
  for (const g of labour.groups) person(g.key, g.label).hours += g.labourHours;
  for (const g of harvest.groups) person(g.key, g.label).kg += g.weightKg;
  const list = [...people.values()]
    .map((p) => ({ ...p, hours: round2(p.hours), kg: round2(p.kg) }))
    .sort((a, b) => b.hours - a.hours || b.kg - a.kg || a.name.localeCompare(b.name));
  const missing = (workers ?? []).filter((w) => w.active && !people.has(`by:${w.id}`)).map((w) => w.name);
  return { date, hours: round2(labour.totals.labourHours), kg: round2(harvest.totals.weightKg), people: list, missing };
}
