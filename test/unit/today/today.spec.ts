import { describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { ActivitiesService } from '../../../src/modules/activities/activities.service';
import type { HarvestsService } from '../../../src/modules/harvests/harvests.service';
import type { PhotoFeedService } from '../../../src/modules/photo-feed/photo-feed.service';
import type { PlantingsService } from '../../../src/modules/plantings/plantings.service';
import type { SalesService } from '../../../src/modules/sales/sales.service';
import type { TasksService } from '../../../src/modules/tasks/tasks.service';
import { TodayController } from '../../../src/modules/today/today.controller';
import { TODAY_UPDATES, peopleShort, personName, todayPeople, toUpdates, type UpdateSources } from '../../../src/modules/today/today.logic';
import { TODAY_PHOTOS, TodayService, UPDATE_PHOTOS } from '../../../src/modules/today/today.service';

const owner: FarmContext = {
  farmId: 'f1',
  role: 'owner',
  permissions: ['field:read', 'field:write', 'hours:read', 'sales:read'],
  principal: { kind: 'member', userId: 'u1' },
};
// 6 Dec 2026, 20:00 UTC = 7 Dec 01:30 in India: Today is the farm's day.
const now = new Date('2026-12-06T20:00:00Z');

function setup() {
  const harvests = {
    report: vi.fn(async (_c: FarmContext, q: { groupBy: string; from?: string }) =>
      q.groupBy === 'worker'
        ? { totals: { weightKg: 18.5 }, groups: [{ key: 'by:w1', label: 'Ramesh', weightKg: 12 }, { key: 'by:w2', label: 'sita@gmail.com', weightKg: 6.5 }] }
        : { totals: { weightKg: 142 }, groups: [] },
    ),
    list: vi.fn(async () => [] as unknown[]),
  };
  const activities = {
    labourReport: vi.fn(async (_c: FarmContext, q: { groupBy: string }) =>
      q.groupBy === 'worker'
        ? { totals: { labourHours: 15 }, groups: [{ key: 'by:w1', label: 'Ramesh', labourHours: 8 }, { key: 'by:w3', label: 'Mohan', labourHours: 7 }] }
        : { totals: { labourHours: 312 }, groups: [] },
    ),
    // The newest work entry was saved today on the farm (7 Dec in India).
    list: vi.fn(async () => [{ activityDate: new Date('2026-12-07T00:00:00Z'), createdAt: new Date('2026-12-06T19:00:00Z') }]),
  };
  const tasks = { list: vi.fn(async () => ({ data: [] as unknown[], assignees: [] })) };
  // Harvest photos stay on their harvest's line, so these add no updates.
  const photo = { kind: 'harvest', url: 'https://s/h.jpg', date: '2026-12-07', savedAt: now, by: 'Ramesh', title: 'Okra · 1 kg', where: null, entryId: '1' };
  const photos = { feed: vi.fn(async () => ({ from: 'a', to: 'b', items: Array.from({ length: 10 }, () => photo), more: false })) };
  const plantings = { nudges: vi.fn(async () => ({ unlogged: [], check: [] })) };
  const sales = { recent: vi.fn(async () => [] as unknown[]) };
  const svc = new TodayService(
    harvests as unknown as HarvestsService,
    activities as unknown as ActivitiesService,
    tasks as unknown as TasksService,
    photos as unknown as PhotoFeedService,
    plantings as unknown as PlantingsService,
    sales as unknown as SalesService,
  );
  return { svc, harvests, activities, tasks, photos, plantings, sales };
}

describe('TodayService', () => {
  it('answers the month, who worked today, tasks and a few photos in one go', async () => {
    const { svc, harvests, activities, tasks, photos, plantings, sales } = setup();
    const out = await svc.today(owner, now);
    expect(out).toEqual({
      date: '2026-12-07',
      month: { harvestKg: 142, hours: 312 },
      day: {
        hours: 15,
        kg: 18.5,
        people: [
          { key: 'by:w1', name: 'Ramesh', hours: 8, kg: 12 },
          { key: 'by:w3', name: 'Mohan', hours: 7, kg: 0 },
          { key: 'by:w2', name: 'sita', hours: 0, kg: 6.5 },
        ],
      },
      tasks: { data: [], assignees: [] },
      photos: (await photos.feed.mock.results[0].value).items.slice(0, TODAY_PHOTOS),
      plantings: { unlogged: [], check: [] },
      updates: [
        {
          id: 'work:2026-12-07', kind: 'work', date: '2026-12-07', at: new Date('2026-12-06T19:00:00Z'), title: 'Ramesh, Mohan · 15 h',
          by: null, amountInr: null, photo: null, entryId: null, photoKind: null,
        },
      ],
    });
    expect(sales.recent).toHaveBeenCalledWith(owner, TODAY_UPDATES);
    expect(harvests.list).toHaveBeenCalledWith(owner, { limit: TODAY_UPDATES });
    expect(activities.list).toHaveBeenCalledWith(owner, { limit: 1 });
    expect(harvests.report).toHaveBeenCalledWith(owner, { groupBy: 'month', from: '2026-12-01' });
    expect(harvests.report).toHaveBeenCalledWith(owner, { groupBy: 'worker', from: '2026-12-07' });
    expect(activities.labourReport).toHaveBeenCalledWith(owner, { groupBy: 'month', from: '2026-12-01' });
    expect(activities.labourReport).toHaveBeenCalledWith(owner, { groupBy: 'worker', from: '2026-12-07' });
    expect(tasks.list).toHaveBeenCalledWith(owner, now);
    expect(photos.feed).toHaveBeenCalledWith(owner, {}, UPDATE_PHOTOS);
    expect(plantings.nudges).toHaveBeenCalledWith(owner, now);
  });

  it('leaves out hours, tasks and sales for a role without them', async () => {
    const { svc, activities, tasks, sales } = setup();
    const viewer: FarmContext = { ...owner, role: 'viewer', permissions: ['field:read'] };
    const out = await svc.today(viewer, now);
    expect(out.month.hours).toBeNull();
    expect(out.day.hours).toBe(0);
    expect(out.day.people).toEqual([
      { key: 'by:w1', name: 'Ramesh', hours: 0, kg: 12 },
      { key: 'by:w2', name: 'sita', hours: 0, kg: 6.5 },
    ]);
    expect(out.tasks).toBeNull();
    expect(out.updates).toEqual([]);
    expect(sales.recent).not.toHaveBeenCalled();
    expect(activities.labourReport).not.toHaveBeenCalled();
    expect(tasks.list).not.toHaveBeenCalled();
  });

  it('shows no work line when the newest work entry is from another day', async () => {
    const { svc, activities } = setup();
    activities.list.mockResolvedValueOnce([{ activityDate: new Date('2026-12-05T00:00:00Z'), createdAt: new Date('2026-12-05T10:00:00Z') }]);
    expect((await svc.today(owner, now)).updates.filter((u) => u.kind === 'work')).toEqual([]);
    activities.list.mockResolvedValueOnce([]);
    expect((await svc.today(owner, now)).updates.filter((u) => u.kind === 'work')).toEqual([]);
  });

  it('uses the current time by default', async () => {
    const { svc } = setup();
    const out = await svc.today(owner);
    expect(out.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('todayPeople', () => {
  it('sorts by hours, then kg, then name, and rounds', () => {
    expect(
      todayPeople(
        [{ key: 'a', label: 'Bina', labourHours: 2.004 }, { key: 'b', label: 'Asha', labourHours: 2 }],
        [{ key: 'b', label: 'Asha', weightKg: 1.236 }, { key: 'c', label: 'Chandu', weightKg: 1 }, { key: 'd', label: 'Anu', weightKg: 1 }],
      ).map((p) => [p.name, p.hours, p.kg]),
    ).toEqual([['Asha', 2, 1.24], ['Bina', 2, 0], ['Anu', 0, 1], ['Chandu', 0, 1]]);
  });

  it('shows the part of an email before @', () => {
    expect(personName('ram@x.in')).toBe('ram');
    expect(personName('Ram')).toBe('Ram');
    expect(personName('@odd')).toBe('@odd');
  });
});

describe('toUpdates', () => {
  const at = (iso: string) => new Date(iso);
  const sources = (over: Partial<UpdateSources> = {}): UpdateSources => ({
    today: '2026-12-16',
    sales: [],
    harvests: [],
    photos: [],
    tasks: [],
    work: { people: [], hours: 0, at: null },
    ...over,
  });
  const sale = (id: string, over: object = {}) => ({
    id, saleDate: at('2026-12-16'), crop: { name: 'Tomato' }, customer: null, market: false, amountInr: 300,
    createdAt: at('2026-12-16T12:00:00Z'), enteredByLabel: 'gagan@x.in', ...over,
  });

  it('names a sale by buyer, market or walk-in, and other goods', () => {
    const out = toUpdates(sources({
      sales: [
        sale('1', { customer: { name: 'Hotel Shree' } }),
        sale('2', { market: true, createdAt: at('2026-12-16T11:00:00Z') }),
        sale('3', { crop: null, createdAt: at('2026-12-16T10:00:00Z') }),
      ],
    }));
    expect(out.map((u) => [u.id, u.title, u.by, u.amountInr])).toEqual([
      ['sale:1', 'Tomato to Hotel Shree', 'gagan', 300],
      ['sale:2', 'Tomato at market', 'gagan', 300],
      ['sale:3', 'Other goods, walk-in', 'gagan', 300],
    ]);
  });

  it('shows a harvest with its first picture, never a video, and who picked it', () => {
    const h = { id: '5', harvestDate: at('2026-12-16'), crop: { name: 'Okra' }, weightKg: 12.004, worker: { name: 'Ramesh Kumar' }, enteredByLabel: 'Gagan', createdAt: at('2026-12-16T08:00:00Z') };
    const out = toUpdates(sources({
      harvests: [
        { ...h, photos: [{ url: 'https://s/f/videos/2026-12/a.mp4' }, { url: 'https://s/f/harvests/b.jpg' }] },
        { ...h, id: '6', crop: null, worker: null, enteredByLabel: null, photos: [{ url: 'https://s/f/videos/2026-12/c.m4a' }] },
      ],
    }));
    expect(out.map((u) => [u.title, u.by, u.photo, u.entryId])).toEqual([
      ['Okra · 12 kg', 'Ramesh Kumar', 'https://s/f/harvests/b.jpg', '5'],
      ['Harvest · 12 kg', null, null, '6'],
    ]);
  });

  it('makes one line per photographed entry, leaving harvest photos on their harvest', () => {
    const p = { kind: 'work', date: '2026-12-16', savedAt: at('2026-12-16T09:00:00Z'), by: 'Sita', title: 'Photo update', where: 'Okra field', entryId: '9' };
    const out = toUpdates(sources({
      photos: [
        { ...p, url: 'https://s/f/videos/2026-12/v.mp4' },
        { ...p, url: 'https://s/f/a.jpg' },
        { ...p, url: 'https://s/f/b.jpg' },
        { ...p, kind: 'harvest', entryId: '5', url: 'https://s/f/h.jpg' },
        { ...p, kind: 'tree', title: 'Tree S-001 · Guava', where: null, entryId: '3', url: 'https://s/f/t.jpg', savedAt: at('2026-12-16T07:00:00Z') },
        { ...p, title: 'Weeding', entryId: '10', url: 'https://s/f/w.jpg', savedAt: at('2026-12-16T06:00:00Z') },
      ],
    }));
    expect(out.map((u) => [u.id, u.title, u.photo, u.photoKind])).toEqual([
      ['photo:work:9', 'Photo update · Okra field', 'https://s/f/a.jpg', 'work'],
      ['photo:tree:3', 'Tree S-001 · Guava', 'https://s/f/t.jpg', 'tree'],
      ['photo:work:10', 'Weeding', 'https://s/f/w.jpg', 'work'],
    ]);
  });

  it('shows a task only when it is given or done', () => {
    const t = { title: 'Order neem cake', doneOn: null, doneAt: null, doneByLabel: null, enteredByLabel: 'Gagan', createdAt: at('2026-12-15T05:00:00Z') };
    const out = toUpdates(sources({
      tasks: [
        { ...t, id: '1', done: false },
        { ...t, id: '2', done: true, doneOn: at('2026-12-16'), doneAt: at('2026-12-16T09:32:00Z'), doneByLabel: 'Sita' },
        // Done, but its day is missing (never happens): skipped.
        { ...t, id: '3', done: true },
        // Given three weeks ago and still open: long tasks take no room.
        { ...t, id: '4', done: false, createdAt: at('2026-11-20T05:00:00Z') },
      ],
    }));
    expect(out.map((u) => [u.id, u.kind, u.date, u.by])).toEqual([
      ['task-done:2', 'task-done', '2026-12-16', 'Sita'],
      ['task-new:1', 'task-new', '2026-12-15', 'Gagan'],
    ]);
  });

  it("adds today's work as one line of the people who worked hours", () => {
    const people = [
      { key: 'a', name: 'Ramesh Kumar', hours: 8, kg: 12 },
      { key: 'b', name: 'Sita', hours: 7, kg: 0 },
      { key: 'c', name: 'Mohan', hours: 6, kg: 0 },
      { key: 'd', name: 'Prabha', hours: 0, kg: 3 },
    ];
    const [work] = toUpdates(sources({ work: { people, hours: 21.004, at: at('2026-12-16T10:00:00Z') } }));
    expect(work).toMatchObject({ id: 'work:2026-12-16', kind: 'work', title: 'Ramesh, Sita +1 · 21 h' });
    expect(toUpdates(sources({ work: { people: [people[3]], hours: 0, at: at('2026-12-16T10:00:00Z') } }))).toEqual([]);
  });

  it('keeps the last week, newest day first, then latest, at most TODAY_UPDATES', () => {
    const out = toUpdates(sources({
      sales: [
        sale('old', { saleDate: at('2026-12-09'), createdAt: at('2026-12-16T13:00:00Z') }),
        sale('edge', { saleDate: at('2026-12-10') }),
        sale('ahead', { saleDate: at('2026-12-17') }),
        sale('a', { createdAt: at('2026-12-16T09:00:00Z') }),
        sale('b', { createdAt: at('2026-12-16T09:00:00Z') }),
        ...Array.from({ length: 10 }, (_, i) => sale(`x${i}`, { saleDate: at('2026-12-14') })),
      ],
    }));
    expect(out).toHaveLength(TODAY_UPDATES);
    expect(out.slice(0, 3).map((u) => u.id)).toEqual(['sale:a', 'sale:b', 'sale:x0']);
    expect(out.map((u) => u.id)).not.toContain('sale:old');
    expect(out.map((u) => u.id)).not.toContain('sale:ahead');
    expect(toUpdates(sources({ sales: [sale('edge', { saleDate: at('2026-12-10') })] })).map((u) => u.id)).toEqual(['sale:edge']);
  });

  it('shortens names to first names', () => {
    expect(peopleShort(['Ramesh Kumar', 'Sita'])).toBe('Ramesh, Sita');
    expect(peopleShort(['A', 'B', 'C', 'D'])).toBe('A, B +2');
  });
});

describe('TodayController', () => {
  it('passes the farm on', async () => {
    const today = { today: vi.fn(async () => 'answer') };
    const c = new TodayController(today as unknown as TodayService);
    await expect(c.get(owner)).resolves.toBe('answer');
    expect(today.today).toHaveBeenCalledWith(owner);
  });
});
