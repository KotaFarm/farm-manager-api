import { round2 } from '../activities/activity.view';

/** Report groups by person (`by:<id>` keys), as the labour and harvest reports answer them. */
interface LabourGroup {
  key: string;
  label: string;
  labourHours: number;
}
interface HarvestGroup {
  key: string;
  label: string;
  weightKg: number;
}

/** One person's work today on the owner's Today tab. */
export interface TodayPerson {
  key: string;
  name: string;
  hours: number;
  kg: number;
}

/**
 * A name to show: someone known only by their email (a worker added by
 * Gmail before their first Google sign-in, an owner whose Google name isn't
 * on file yet) shows the part before the @.
 */
export function personName(label: string): string {
  const at = label.indexOf('@');
  return at > 0 ? label.slice(0, at) : label;
}

/** Today's labour and harvest (both grouped by person) as one list, most hours first. */
export function todayPeople(labour: LabourGroup[], harvest: HarvestGroup[]): TodayPerson[] {
  const people = new Map<string, TodayPerson>();
  const person = (key: string, name: string) => {
    const p = people.get(key) ?? { key, name: personName(name), hours: 0, kg: 0 };
    people.set(key, p);
    return p;
  };
  for (const g of labour) person(g.key, g.label).hours += g.labourHours;
  for (const g of harvest) person(g.key, g.label).kg += g.weightKg;
  return [...people.values()]
    .map((p) => ({ ...p, hours: round2(p.hours), kg: round2(p.kg) }))
    .sort((a, b) => b.hours - a.hours || b.kg - a.kg || a.name.localeCompare(b.name));
}
