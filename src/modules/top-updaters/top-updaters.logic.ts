import { addDays, istDay, weekStartOf } from '../farm-health/farm-health.logic';

/**
 * Weekly "top updater" (Gagan, Dec 2026: "to encourage managers or workers
 * to keep making updates… congratulations, you made the most updates last
 * week"). Pure rules, no database: which week, what counts, who wins.
 */

/** Kinds of entry that count. */
export const STAR_KINDS = ['work', 'harvest', 'sale', 'photo', 'tree', 'planting', 'task'] as const;
export type StarKind = (typeof STAR_KINDS)[number];
export type StarCounts = Record<StarKind, number>;

/** Fewer counted entries than this in a week: no trophy that week. */
export const MIN_ENTRIES = 5;
/**
 * Entries of last week saved this long after it ended still count (a phone
 * that was offline on Sunday syncs on Monday morning). After that the
 * winners stay put for the rest of the week.
 */
export const LATE_SYNC_HOURS = 6;

const IST_MS = 330 * 60_000;

/** Last week in India time: Monday and Sunday (UTC-midnight Dates like @db.Date) and when saves stop counting. */
export function lastWeek(now: number): {
  from: Date;
  to: Date;
  savedBefore: Date;
} {
  const thisMonday = weekStartOf(istDay(now));
  return {
    from: addDays(thisMonday, -7),
    to: addDays(thisMonday, -1),
    savedBefore: new Date(thisMonday.getTime() - IST_MS + LATE_SYNC_HOURS * 3_600_000),
  };
}

/** One counted row: whose (`m:<profile id>` / `w:<worker id>`), which kind, how many. */
export interface CountRow {
  who: string;
  kind: string;
  n: number;
}

/** Someone in the race: a worker, or a member whose role adds field work but doesn't run the farm (a Manager). */
export interface Racer {
  who: string;
  id: string;
  name: string;
  kind: 'worker' | 'manager';
}

export interface Star {
  id: string;
  name: string;
  kind: 'worker' | 'manager';
  total: number;
  counts: StarCounts;
}

const empty = (): StarCounts => ({
  work: 0,
  harvest: 0,
  sale: 0,
  photo: 0,
  tree: 0,
  planting: 0,
  task: 0,
});

/** Everyone in the race with their counts, most first (people not in the race, e.g. Owners, are left out). */
export function toBoard(rows: CountRow[], racers: Racer[]): Star[] {
  const byWho = new Map(racers.map((r) => [r.who, r]));
  const stars = new Map<string, Star>();
  for (const row of rows) {
    const racer = byWho.get(row.who);
    if (!racer || !(STAR_KINDS as readonly string[]).includes(row.kind)) continue;
    let star = stars.get(row.who);
    if (!star) {
      star = {
        id: racer.id,
        name: racer.name,
        kind: racer.kind,
        total: 0,
        counts: empty(),
      };
      stars.set(row.who, star);
    }
    star.counts[row.kind as StarKind] += row.n;
    star.total += row.n;
  }
  return [...stars.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** The winners of one group: the most entries, at least MIN_ENTRIES; a tie shares the trophy. */
export function winners(board: Star[], kind: Star['kind']): Star[] {
  const group = board.filter((s) => s.kind === kind);
  const top = group[0]?.total ?? 0;
  return top < MIN_ENTRIES ? [] : group.filter((s) => s.total === top);
}

/** What the Hindi weekly message counts in, in the order said. */
const HINDI: Record<StarKind, string> = { work: 'काम', harvest: 'तुड़ाई', sale: 'बिक्री', photo: 'फ़ोटो', tree: 'पेड़', planting: 'बुआई', task: 'टास्क' };

/**
 * The Monday message to a worker about their own week (Gagan, Dec 2026:
 * encouragement, never a comparison): "शाबाश Raju! 🙏" / "पिछले हफ़्ते आपने
 * 20 एंट्री दर्ज कीं (काम 14, फ़ोटो 6)। धन्यवाद 🙏". Nothing is sent for a
 * week with no entries.
 */
export function cheerMessage(name: string, star: Pick<Star, 'total' | 'counts'>): { title: string; body: string } {
  const parts = STAR_KINDS.filter((k) => star.counts[k] > 0).map((k) => `${HINDI[k]} ${star.counts[k]}`);
  return {
    title: `शाबाश ${name.split(' ')[0]}! 🙏`,
    body: `पिछले हफ़्ते आपने ${star.total} एंट्री दर्ज कीं (${parts.join(', ')})। धन्यवाद 🙏`,
  };
}
