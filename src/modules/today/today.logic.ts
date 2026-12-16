import { round2 } from '../activities/activity.view';
import { isVideoPath } from '../../common/utils/videos';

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

/** Items in Today's "Latest updates" (Gagan, Dec 2026: "latest updates first"). */
export const TODAY_UPDATES = 8;
/** Farm days the updates reach back, today included. */
export const UPDATE_DAYS = 7;

/**
 * One line of "Latest updates": a sale, a harvest, today's work, a photo
 * update (or planting / tree photos), a task done or a task given.
 * Newest first by the entry's day, then by when it happened.
 */
export interface TodayUpdate {
  /** `<kind>:<entry id>`, unique in the list. */
  id: string;
  kind: 'sale' | 'harvest' | 'work' | 'photo' | 'task-done' | 'task-new';
  /** The entry's farm day (ISO date). */
  date: string;
  /** When it happened: saved, or the task marked done. */
  at: Date;
  /** e.g. "Tomato to Hotel Shree", "Okra · 12 kg", "Ramesh, Sita +1 · 21 h", "Order neem cake". */
  title: string;
  /** Who did it, when known. */
  by: string | null;
  /** Sales only. */
  amountInr: number | null;
  /** First photo to show beside it (never a video or voice note), or null. */
  photo: string | null;
  /** The sale, harvest, work entry, planting, tree check or task id; null for today's work. */
  entryId: string | null;
  /** Photo items: which entry the photos belong to. */
  photoKind: 'work' | 'planting' | 'tree' | null;
}

interface SaleIn {
  id: bigint | string;
  saleDate: Date;
  crop: { name: string } | null;
  customer: { name: string } | null;
  market: boolean;
  amountInr: number;
  createdAt: Date;
  enteredByLabel: string;
}
interface HarvestIn {
  id: bigint | string;
  harvestDate: Date;
  crop: { name: string } | null;
  weightKg: number;
  worker: { name: string } | null;
  enteredByLabel: string | null;
  photos: { url: string }[];
  createdAt: Date;
}
interface PhotoIn {
  kind: string;
  url: string;
  date: string;
  savedAt: Date;
  by: string;
  title: string;
  where: string | null;
  entryId: string;
}
interface TaskIn {
  id: bigint | string;
  title: string;
  done: boolean;
  doneOn: Date | null;
  doneAt: Date | null;
  doneByLabel: string | null;
  enteredByLabel: string | null;
  createdAt: Date;
}

export interface UpdateSources {
  /** Today's farm day (ISO). */
  today: string;
  sales: SaleIn[];
  harvests: HarvestIn[];
  /** Photo feed items, newest first. */
  photos: PhotoIn[];
  tasks: TaskIn[];
  /** Who worked today (from the reports) and the newest work entry's save time today. */
  work: { people: TodayPerson[]; hours: number; at: Date | null };
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** India is UTC+05:30 (like `farmDay`). */
const farmDayOf = (d: Date) => isoDay(new Date(d.getTime() + 330 * 60_000));
const firstImage = (urls: string[]) => urls.find((u) => !isVideoPath(u)) ?? null;
const nameOrNull = (s: string | null | undefined) => (s ? personName(s) : null);

/** "Ramesh, Sita" or "Ramesh, Sita +2" (first names). */
export function peopleShort(names: string[]): string {
  const first = names.map((n) => n.split(' ')[0]);
  return first.length > 2 ? `${first.slice(0, 2).join(', ')} +${first.length - 2}` : first.join(', ');
}

/**
 * Today's "Latest updates": the newest `TODAY_UPDATES` things that happened
 * on the farm in the last `UPDATE_DAYS` farm days. Today's work is one line
 * (who and how many hours, from the reports), so a busy day of entries
 * doesn't push everything else out; photos of one entry are one line;
 * harvest photos stay on their harvest's line. Tasks show only when
 * something happens to them (given or done), so long tasks don't take room.
 */
export function toUpdates(s: UpdateSources): TodayUpdate[] {
  const start = new Date(`${s.today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (UPDATE_DAYS - 1));
  const since = isoDay(start);
  const base = { by: null, amountInr: null, photo: null, entryId: null, photoKind: null } as const;
  const items: TodayUpdate[] = [];

  for (const x of s.sales) {
    const crop = x.crop?.name ?? 'Other goods';
    const to = x.customer ? `${crop} to ${x.customer.name}` : x.market ? `${crop} at market` : `${crop}, walk-in`;
    items.push({ ...base, id: `sale:${x.id}`, kind: 'sale', date: isoDay(x.saleDate), at: x.createdAt, title: to, by: nameOrNull(x.enteredByLabel), amountInr: x.amountInr, entryId: String(x.id) });
  }
  for (const h of s.harvests) {
    items.push({
      ...base, id: `harvest:${h.id}`, kind: 'harvest', date: isoDay(h.harvestDate), at: h.createdAt,
      title: `${h.crop?.name ?? 'Harvest'} · ${round2(h.weightKg)} kg`, by: nameOrNull(h.worker?.name ?? h.enteredByLabel),
      photo: firstImage(h.photos.map((p) => p.url)), entryId: String(h.id),
    });
  }
  const seen = new Map<string, TodayUpdate>();
  for (const p of s.photos) {
    if (p.kind === 'harvest') continue;
    const key = `photo:${p.kind}:${p.entryId}`;
    const had = seen.get(key);
    if (had) {
      had.photo ??= firstImage([p.url]);
      continue;
    }
    const title = p.where && p.title === 'Photo update' ? `${p.title} · ${p.where}` : p.title;
    const item: TodayUpdate = {
      ...base, id: key, kind: 'photo', date: p.date, at: p.savedAt, title, by: nameOrNull(p.by),
      photo: firstImage([p.url]), entryId: p.entryId, photoKind: p.kind as TodayUpdate['photoKind'],
    };
    seen.set(key, item);
    items.push(item);
  }
  for (const t of s.tasks) {
    if (t.done && t.doneOn && t.doneAt) {
      items.push({ ...base, id: `task-done:${t.id}`, kind: 'task-done', date: isoDay(t.doneOn), at: t.doneAt, title: t.title, by: nameOrNull(t.doneByLabel), entryId: String(t.id) });
    } else if (!t.done) {
      items.push({ ...base, id: `task-new:${t.id}`, kind: 'task-new', date: farmDayOf(t.createdAt), at: t.createdAt, title: t.title, by: nameOrNull(t.enteredByLabel), entryId: String(t.id) });
    }
  }
  const workers = s.work.people.filter((p) => p.hours > 0);
  if (workers.length && s.work.at) {
    items.push({ ...base, id: `work:${s.today}`, kind: 'work', date: s.today, at: s.work.at, title: `${peopleShort(workers.map((p) => p.name))} · ${round2(s.work.hours)} h` });
  }

  return items
    .filter((i) => i.date >= since && i.date <= s.today)
    .sort((a, b) => b.date.localeCompare(a.date) || b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
    .slice(0, TODAY_UPDATES);
}
