import { useEffect, useRef } from 'react';
import { formatDate } from './records/format';
import { useSaved } from './useSaved';

/**
 * Last week's top updaters (Gagan, Dec 2026: "to encourage managers or
 * workers to keep making updates… congratulations, you made the most
 * updates last week"). The API picks the winners (`GET /top-updaters`:
 * India weeks, at most one entry per kind, place and day counts, one
 * trophy for workers and one for Managers); the app only shows them
 * (`components/Trophy.tsx`).
 */

export type StarKind = 'work' | 'harvest' | 'sale' | 'photo' | 'tree' | 'planting' | 'task';

export interface Star {
  id: string;
  name: string;
  kind: 'worker' | 'manager';
  total: number;
  counts: Record<StarKind, number>;
}

export interface TopUpdaters {
  /** Last week's Monday and Sunday (India), "2026-12-07". */
  from: string;
  to: string;
  /** Who won: sent to Owners only (empty for everyone else: no competition, Gagan). */
  workers: Star[];
  managers: Star[];
  /** The caller's own trophy, or null. */
  me: Star | null;
  /** The caller's own week, trophy or not (null with no entries; missing from older answers). */
  mine?: Week | null;
}

/** What one person saved last week (the worker home's "your week" card). */
export interface Week {
  total: number;
  counts: Record<StarKind, number>;
}

/** Each kind as a picture and a word, in the order they are shown. */
export const STAR_KINDS: {
  kind: StarKind;
  emoji: string;
  en: string;
  hi: string;
}[] = [
  { kind: 'work', emoji: '🧑‍🌾', en: 'Work', hi: 'काम' },
  { kind: 'harvest', emoji: '🧺', en: 'Harvest', hi: 'तुड़ाई' },
  { kind: 'sale', emoji: '🛒', en: 'Sales', hi: 'बिक्री' },
  { kind: 'photo', emoji: '📷', en: 'Photos', hi: 'फ़ोटो' },
  { kind: 'tree', emoji: '🌳', en: 'Tree checks', hi: 'पेड़' },
  { kind: 'planting', emoji: '🌱', en: 'Plantings', hi: 'बुआई' },
  { kind: 'task', emoji: '✅', en: 'Tasks', hi: 'टास्क' },
];

/** The kinds this person saved, with how many (none left out but zeros). */
export function starItems(star: Pick<Star, 'counts'>) {
  return STAR_KINDS.filter((k) => star.counts[k.kind] > 0).map((k) => ({
    ...k,
    n: star.counts[k.kind],
  }));
}

/** "7 Dec – 13 Dec". */
export function weekLabel(t: Pick<TopUpdaters, 'from' | 'to'>, now?: Date): string {
  return `${formatDate(t.from, now)} – ${formatDate(t.to, now)}`;
}

/** What 🔊 says on the celebration, in Hindi. */
export function trophySpeech(star: Star): string {
  const items = starItems(star)
    .map((k) => `${k.hi} ${k.n}`)
    .join(', ');
  return `शाबाश ${star.name}! पिछले हफ़्ते आपने सबसे ज़्यादा काम दर्ज किया। ${items}। ऐसे ही लिखते रहिए।`;
}

/** What 🔊 says on the "your week" card: about their own week only, never a comparison. */
export function weekSpeech(name: string, week: Week): string {
  const items = starItems(week)
    .map((k) => `${k.hi} ${k.n}`)
    .join(', ');
  return `शाबाश ${name}! पिछले हफ़्ते आपने ${week.total} एंट्री दर्ज कीं। ${items}। धन्यवाद।`;
}

/**
 * Last week's top updaters: the copy saved on the phone at once, then the
 * server's answer (saved under that key). `load` asks the server; with no
 * signal the saved copy stays. Nothing (null key) until signed in.
 */
export function useTopUpdaters(load: () => Promise<TopUpdaters>, key: string | null): TopUpdaters | null {
  const [data, setData] = useSaved<TopUpdaters | null>(key, null);
  // The newest `load` (callers pass a new function on every draw).
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    if (!key) return;
    let live = true;
    // Started on a promise, so a failure of any kind only keeps the saved copy.
    Promise.resolve()
      .then(() => latest.current())
      .then(
        (fresh) => {
          if (live) setData(fresh);
        },
        () => undefined, // no signal: keep the saved copy
      );
    return () => {
      live = false;
    };
  }, [key, setData]);
  return data;
}
