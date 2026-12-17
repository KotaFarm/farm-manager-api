import { Platform } from 'react-native';
import { appHeaders } from './api';
import { KEYS, load, save } from './storage';

/**
 * App use, for the Owner's insights (More → People → App use): which
 * screens people open, for how long, and what they do there (save, edit,
 * delete). Only fixed route and action names are kept, never typed text,
 * names or photos. Events wait on the phone and go in batches, so they
 * cost nothing while there is no signal.
 *
 * Names for later analysis:
 * - screen visits: the route (`owner-add-work`, `tree/[id]`), with `ms` on
 *   the screen and the time it opened (at);
 * - actions: `<verb>:<thing>` (`save:work`, `save:harvest`, `save:photo`,
 *   `edit:harvest`, `delete:work`, `save:sale`, `edit:tree`…), with the
 *   screen they happened on.
 */
export interface UsageEvent {
  id: string;
  kind: 'screen' | 'action';
  name: string;
  screen?: string;
  ms?: number;
  at: string;
  /** Who it belongs to on this phone (`owner:<farmId>` or `worker:<id>`): sent only with that sign-in. */
  by: string;
}

export type UsageBatch = { events: Omit<UsageEvent, 'by'>[]; platform: string; appVersion: string | undefined };

/** Most events kept on the phone (the oldest go first). */
export const USAGE_KEEP = 500;
/** Most events in one batch (the API's limit). */
export const USAGE_BATCH = 200;
/** How often an open app sends what it has. */
export const USAGE_FLUSH_MS = 60_000;
/** Longest believed time on one screen (the API's limit): a phone left open. */
export const USAGE_MAX_MS = 6 * 60 * 60 * 1000;
/** Events older than this aren't sent (the API drops them). */
const USAGE_LATE_MS = 29 * 24 * 60 * 60 * 1000;

let who: string | null = null;
let visit: { name: string; since: number; at: string } | null = null;
let paused: string | null = null;
/** Every read-change-write of the saved list runs in turn. */
let chain: Promise<unknown> = Promise.resolve();

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** A route's segments → its name: `['(tabs)', 'tree', '[id]']` → `tree/[id]`; the start page is `index`. */
export function routeName(segments: readonly string[]): string {
  const name = segments
    .filter((s) => !s.startsWith('('))
    .join('/')
    .toLowerCase()
    .replace(/[^a-z0-9/_:.\-[\]]/g, '-')
    .slice(0, 60);
  return name || 'index';
}

function queue(event: Omit<UsageEvent, 'id' | 'by'>): void {
  if (!who) return;
  const e = { id: newId(), by: who, ...event };
  chain = chain.then(async () => {
    const saved = (await load<UsageEvent[]>(KEYS.usage)) ?? [];
    await save(KEYS.usage, [...saved, e].slice(-USAGE_KEEP));
  });
}

/** Whose events these are from now on (null: nobody signed in, nothing is kept). Ends the current visit. */
export function setUsageWho(next: string | null, now = Date.now()): void {
  if (next === who) return;
  closeVisit(now);
  paused = null;
  who = next;
}

/** Ends the open screen visit, keeping how long it lasted. */
export function closeVisit(now = Date.now()): void {
  if (!visit) return;
  const ms = Math.min(Math.max(0, now - visit.since), USAGE_MAX_MS);
  queue({ kind: 'screen', name: visit.name, ms, at: visit.at });
  visit = null;
}

/** A screen opened (the same screen again changes nothing). */
export function openScreen(name: string, now = Date.now()): void {
  if (!who || visit?.name === name) return;
  closeVisit(now);
  visit = { name, since: now, at: new Date(now).toISOString() };
}

/** The app went to the background: the visit ends, and starts again when it comes back. */
export function pauseScreen(now = Date.now()): void {
  if (!visit) return;
  paused = visit.name;
  closeVisit(now);
}

export function resumeScreen(now = Date.now()): void {
  if (paused) openScreen(paused, now);
  paused = null;
}

/** Something done on the current screen: `save:work`, `delete:harvest`… */
export function trackAction(name: string): void {
  queue({ kind: 'action', name, ...(visit ? { screen: visit.name } : {}), at: new Date().toISOString() });
}

/**
 * Sends this person's waiting events (one batch) and forgets them once the
 * server has them. Anything failing (no signal) waits for the next try.
 * Events too old to be accepted, or another person's from before, stay
 * out of the batch (old ones are dropped).
 */
export async function flushUsage(by: string, send: (batch: UsageBatch) => Promise<unknown>, now = Date.now()): Promise<number> {
  await chain;
  const saved = (await load<UsageEvent[]>(KEYS.usage)) ?? [];
  const fresh = saved.filter((e) => now - Date.parse(e.at) < USAGE_LATE_MS);
  const mine = fresh.filter((e) => e.by === by).slice(0, USAGE_BATCH);
  if (mine.length) {
    const appVersion = appHeaders()['X-App-Version'];
    await send({ events: mine.map(({ by: _by, ...e }) => e), platform: Platform.OS, appVersion });
  }
  const sent = new Set(mine.map((e) => e.id));
  chain = chain.then(async () => {
    const latest = (await load<UsageEvent[]>(KEYS.usage)) ?? [];
    await save(KEYS.usage, latest.filter((e) => !sent.has(e.id) && now - Date.parse(e.at) < USAGE_LATE_MS));
  });
  await chain;
  return mine.length;
}

/** For tests: forget the open visit and who is signed in. */
export function resetUsage(): void {
  who = null;
  visit = null;
  paused = null;
  chain = Promise.resolve();
}

/** Readable names for routes on the App use card (others show the route). */
export const SCREEN_LABELS: Record<string, string> = {
  index: 'Start',
  home: 'Worker home',
  'add-work': 'Add work (worker)',
  'add-harvest': 'Add harvest (worker)',
  'photo-update': 'Photo update (worker)',
  owner: 'Today',
  'owner-add-work': 'Add work',
  'owner-add-harvest': 'Add harvest',
  'owner-photo-update': 'Photo update',
  harvests: 'Harvest',
  'harvest-months': 'Best months',
  'harvest-report': 'Harvest report (share)',
  'sale-prices': 'Crop prices',
  sales: 'Sales',
  customers: 'Customers',
  expenses: 'Expenses',
  plantings: 'Plantings',
  trees: 'Trees',
  'tree/[id]': 'One tree',
  'forest/[id]': 'Planted forest',
  photos: 'Photos',
  reports: 'Hours worked',
  'farm-health': 'Farm health',
  'farm-review': 'Farm review',
  more: 'More',
  people: 'People',
  workers: 'Workers',
  team: 'Team',
  crops: 'Crops',
  fields: 'Fields',
  'work-types': 'Work types',
  'farm-profile': 'Farm profile',
  setup: 'Farm setup',
};

export function screenLabel(name: string): string {
  return SCREEN_LABELS[name] ?? name;
}

/** Form screens and the action that means "finished": opened but not saved shows where people give up. */
export const FORMS: { screen: string; action: string }[] = [
  { screen: 'add-work', action: 'save:work' },
  { screen: 'add-harvest', action: 'save:harvest' },
  { screen: 'photo-update', action: 'save:photo' },
  { screen: 'owner-add-work', action: 'save:work' },
  { screen: 'owner-add-harvest', action: 'save:harvest' },
  { screen: 'owner-photo-update', action: 'save:photo' },
];

export interface FormUse {
  screen: string;
  opened: number;
  saved: number;
}

/** Per form opened in the period: times opened, and saves done on it. */
export function formUse(events: { kind: string; name: string; screen?: string | null; count: number }[]): FormUse[] {
  return FORMS.flatMap(({ screen, action }) => {
    const opened = events.find((e) => e.kind === 'screen' && e.name === screen)?.count ?? 0;
    if (!opened) return [];
    const saved = events.find((e) => e.kind === 'action' && e.name === action && e.screen === screen)?.count ?? 0;
    return [{ screen, opened, saved }];
  });
}
