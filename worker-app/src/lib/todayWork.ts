import { round2 } from './draft';
import type { HarvestReport, LabourReport } from './types';

/** Who worked on the farm today, for the owner's Today tab. */
export interface TodayWork {
  /** YYYY-MM-DD the numbers are for (a saved copy from another day is not shown). */
  date: string;
  hours: number;
  kg: number;
  /** Everyone with an entry today, most hours first. */
  people: { key: string; name: string; hours: number; kg: number }[];
}

/**
 * A name to show: someone known only by their email (a worker added by
 * Gmail before their first Google sign-in, an owner whose Google name
 * isn't on file yet) shows the part before the @.
 */
export function personName(label: string): string {
  const at = label.indexOf('@');
  return at > 0 ? label.slice(0, at) : label;
}

/** Put today's labour and harvest (both grouped by worker) together. */
export function todayWork(date: string, labour: LabourReport, harvest: HarvestReport): TodayWork {
  const people = new Map<string, { key: string; name: string; hours: number; kg: number }>();
  const person = (key: string, name: string) => {
    const p = people.get(key) ?? { key, name: personName(name), hours: 0, kg: 0 };
    people.set(key, p);
    return p;
  };
  for (const g of labour.groups) person(g.key, g.label).hours += g.labourHours;
  for (const g of harvest.groups) person(g.key, g.label).kg += g.weightKg;
  const list = [...people.values()]
    .map((p) => ({ ...p, hours: round2(p.hours), kg: round2(p.kg) }))
    .sort((a, b) => b.hours - a.hours || b.kg - a.kg || a.name.localeCompare(b.name));
  return { date, hours: round2(labour.totals.labourHours), kg: round2(harvest.totals.weightKg), people: list };
}
