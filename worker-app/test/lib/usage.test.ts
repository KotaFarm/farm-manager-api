import AsyncStorage from '@react-native-async-storage/async-storage';
import { KEYS } from '../../src/lib/storage';
import { entryAction, type PendingEntry } from '../../src/lib/outbox';
import {
  USAGE_BATCH,
  USAGE_KEEP,
  USAGE_MAX_MS,
  closeVisit,
  flushUsage,
  formUse,
  openScreen,
  pauseScreen,
  resetUsage,
  resumeScreen,
  routeName,
  screenLabel,
  setUsageWho,
  trackAction,
  type UsageEvent,
} from '../../src/lib/usage';

const T0 = Date.parse('2026-12-04T10:00:00.000Z');

async function saved(): Promise<UsageEvent[]> {
  return JSON.parse((await AsyncStorage.getItem(KEYS.usage)) ?? '[]');
}
/** Waits for queued writes (a flush with nothing of its own). */
const settle = () => flushUsage('nobody', jest.fn(), T0);

beforeEach(async () => {
  resetUsage();
  await AsyncStorage.clear();
});

test('names routes without groups, the start page as index', () => {
  expect(routeName(['(tabs)', 'tree', '[id]'])).toBe('tree/[id]');
  expect(routeName([])).toBe('index');
  expect(routeName(['Owner Add!'])).toBe('owner-add-');
  expect(screenLabel('owner-add-work')).toBe('Add work');
  expect(screenLabel('new-thing')).toBe('new-thing');
});

test('keeps nothing while nobody is signed in', async () => {
  openScreen('owner', T0);
  trackAction('save:work');
  closeVisit(T0 + 1000);
  await settle();
  expect(await saved()).toEqual([]);
});

test('a visit ends when another screen opens, with its time on screen', async () => {
  setUsageWho('owner:f1', T0);
  openScreen('owner', T0);
  openScreen('owner', T0 + 500); // same screen: still one visit
  openScreen('owner-add-work', T0 + 4000);
  trackAction('save:work');
  openScreen('owner', T0 + 9000 + USAGE_MAX_MS); // a phone left open counts the longest believed
  await settle();
  const [visit, action, long] = await saved();
  expect(visit).toMatchObject({ kind: 'screen', name: 'owner', ms: 4000, at: '2026-12-04T10:00:00.000Z', by: 'owner:f1' });
  expect(action).toMatchObject({ kind: 'action', name: 'save:work', screen: 'owner-add-work', by: 'owner:f1' });
  expect(long).toMatchObject({ kind: 'screen', name: 'owner-add-work', ms: USAGE_MAX_MS });
  expect(visit.id).toMatch(/^[a-z0-9]{8,}$/);
});

test('an action off any screen has none; a backwards clock counts 0 ms', async () => {
  setUsageWho('worker:w1');
  trackAction('save:harvest');
  openScreen('home', T0);
  closeVisit(T0 - 10);
  closeVisit(); // nothing open
  await settle();
  const [action, visit] = await saved();
  expect(action.screen).toBeUndefined();
  expect(visit.ms).toBe(0);
});

test('background ends the visit and the same screen starts again on return', async () => {
  setUsageWho('owner:f1', T0);
  resumeScreen(T0); // nothing paused
  pauseScreen(T0); // nothing open
  openScreen('sales', T0);
  pauseScreen(T0 + 2000);
  resumeScreen(T0 + 60_000);
  closeVisit(T0 + 61_000);
  await settle();
  expect((await saved()).map((e) => [e.name, e.ms])).toEqual([
    ['sales', 2000],
    ['sales', 1000],
  ]);
});

test('switching person ends the visit; setting the same person changes nothing', async () => {
  setUsageWho('worker:w1', T0);
  openScreen('home', T0);
  setUsageWho('worker:w1', T0 + 100);
  setUsageWho('worker:w2', T0 + 3000);
  await settle();
  expect(await saved()).toEqual([expect.objectContaining({ name: 'home', ms: 3000, by: 'worker:w1' })]);
});

test('keeps the newest events only', async () => {
  setUsageWho('owner:f1');
  for (let i = 0; i < USAGE_KEEP + 3; i++) trackAction(`save:n${i}`);
  await settle();
  const all = await saved();
  expect(all).toHaveLength(USAGE_KEEP);
  expect(all[0].name).toBe('save:n3');
});

test("sends this person's events in one batch and forgets them; others' wait, too old ones go", async () => {
  const at = (ms: number) => new Date(ms).toISOString();
  const events: UsageEvent[] = [
    { id: 'a1', kind: 'action', name: 'save:work', at: at(T0), by: 'owner:f1' },
    { id: 'b1', kind: 'action', name: 'save:work', at: at(T0), by: 'worker:w1' },
    { id: 'old', kind: 'action', name: 'save:work', at: at(T0 - 40 * 86_400_000), by: 'owner:f1' },
  ];
  await AsyncStorage.setItem(KEYS.usage, JSON.stringify(events));
  const send = jest.fn(async () => undefined);
  expect(await flushUsage('owner:f1', send, T0)).toBe(1);
  expect(send).toHaveBeenCalledWith({
    events: [{ id: 'a1', kind: 'action', name: 'save:work', at: at(T0) }],
    platform: 'ios',
    appVersion: undefined, // no app.json in tests
  });
  expect((await saved()).map((e) => e.id)).toEqual(['b1']);
});

test('sends at most one batch; nothing to send sends nothing; a failure keeps them', async () => {
  const many = Array.from({ length: USAGE_BATCH + 5 }, (_, i) => ({ id: `e${i}`, kind: 'action', name: 'save:work', at: new Date(T0).toISOString(), by: 'owner:f1' }));
  await AsyncStorage.setItem(KEYS.usage, JSON.stringify(many));
  const send = jest.fn(async () => undefined);
  expect(await flushUsage('owner:f1', send, T0)).toBe(USAGE_BATCH);
  expect((await saved())).toHaveLength(5);
  await expect(flushUsage('owner:f1', jest.fn(async () => Promise.reject(new Error('offline'))), T0)).rejects.toThrow('offline');
  expect(await saved()).toHaveLength(5);
  const none = jest.fn();
  expect(await flushUsage('worker:w9', none, T0)).toBe(0);
  expect(none).not.toHaveBeenCalled();
  await AsyncStorage.clear();
  expect(await flushUsage('owner:f1', none, T0)).toBe(0);
});

test('names outbox entries as actions', () => {
  const base = { payload: { clientId: 'c', lines: [] }, queuedAt: '' } as unknown as PendingEntry;
  expect(entryAction(base)).toBe('save:photo');
  expect(entryAction({ ...base, payload: { clientId: 'c', lines: [{}] } } as unknown as PendingEntry)).toBe('save:work');
  expect(entryAction({ ...base, kind: 'harvest' } as PendingEntry)).toBe('save:harvest');
  expect(entryAction({ ...base, kind: 'fix-harvest' } as PendingEntry)).toBe('edit:harvest');
  expect(entryAction({ ...base, kind: 'delete-harvest' } as PendingEntry)).toBe('delete:harvest');
  expect(entryAction({ ...base, kind: 'delete-work' } as PendingEntry)).toBe('delete:work');
  expect(entryAction({ ...base, kind: 'task-done' } as PendingEntry)).toBe('done:task');
});

test('forms: opened and saved on that screen', () => {
  expect(
    formUse([
      { kind: 'screen', name: 'owner-add-work', count: 10 },
      { kind: 'action', name: 'save:work', screen: 'owner-add-work', count: 6 },
      { kind: 'action', name: 'save:work', screen: 'add-work', count: 2 },
      { kind: 'screen', name: 'add-harvest', count: 3 },
    ]),
  ).toEqual([
    { screen: 'add-harvest', opened: 3, saved: 0 },
    { screen: 'owner-add-work', opened: 10, saved: 6 },
  ]);
});
