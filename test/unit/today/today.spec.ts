import { describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { ActivitiesService } from '../../../src/modules/activities/activities.service';
import type { HarvestsService } from '../../../src/modules/harvests/harvests.service';
import type { PhotoFeedService } from '../../../src/modules/photo-feed/photo-feed.service';
import type { PlantingsService } from '../../../src/modules/plantings/plantings.service';
import type { TasksService } from '../../../src/modules/tasks/tasks.service';
import { TodayController } from '../../../src/modules/today/today.controller';
import { personName, todayPeople } from '../../../src/modules/today/today.logic';
import { TODAY_PHOTOS, TodayService } from '../../../src/modules/today/today.service';

const owner: FarmContext = {
  farmId: 'f1',
  role: 'owner',
  permissions: ['field:read', 'field:write', 'hours:read'],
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
  };
  const activities = {
    labourReport: vi.fn(async (_c: FarmContext, q: { groupBy: string }) =>
      q.groupBy === 'worker'
        ? { totals: { labourHours: 15 }, groups: [{ key: 'by:w1', label: 'Ramesh', labourHours: 8 }, { key: 'by:w3', label: 'Mohan', labourHours: 7 }] }
        : { totals: { labourHours: 312 }, groups: [] },
    ),
  };
  const tasks = { list: vi.fn(async () => ({ data: ['task'], assignees: [] })) };
  const photos = { feed: vi.fn(async () => ({ from: 'a', to: 'b', items: ['photo'], more: false })) };
  const plantings = { nudges: vi.fn(async () => ({ unlogged: [], check: [] })) };
  const svc = new TodayService(
    harvests as unknown as HarvestsService,
    activities as unknown as ActivitiesService,
    tasks as unknown as TasksService,
    photos as unknown as PhotoFeedService,
    plantings as unknown as PlantingsService,
  );
  return { svc, harvests, activities, tasks, photos, plantings };
}

describe('TodayService', () => {
  it('answers the month, who worked today, tasks and a few photos in one go', async () => {
    const { svc, harvests, activities, tasks, photos, plantings } = setup();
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
      tasks: { data: ['task'], assignees: [] },
      photos: ['photo'],
      plantings: { unlogged: [], check: [] },
    });
    expect(harvests.report).toHaveBeenCalledWith(owner, { groupBy: 'month', from: '2026-12-01' });
    expect(harvests.report).toHaveBeenCalledWith(owner, { groupBy: 'worker', from: '2026-12-07' });
    expect(activities.labourReport).toHaveBeenCalledWith(owner, { groupBy: 'month', from: '2026-12-01' });
    expect(activities.labourReport).toHaveBeenCalledWith(owner, { groupBy: 'worker', from: '2026-12-07' });
    expect(tasks.list).toHaveBeenCalledWith(owner, now);
    expect(photos.feed).toHaveBeenCalledWith(owner, {}, TODAY_PHOTOS);
    expect(plantings.nudges).toHaveBeenCalledWith(owner, now);
  });

  it('leaves out hours and tasks for a role without them', async () => {
    const { svc, activities, tasks } = setup();
    const viewer: FarmContext = { ...owner, role: 'viewer', permissions: ['field:read'] };
    const out = await svc.today(viewer, now);
    expect(out.month.hours).toBeNull();
    expect(out.day.hours).toBe(0);
    expect(out.day.people).toEqual([
      { key: 'by:w1', name: 'Ramesh', hours: 0, kg: 12 },
      { key: 'by:w2', name: 'sita', hours: 0, kg: 6.5 },
    ]);
    expect(out.tasks).toBeNull();
    expect(activities.labourReport).not.toHaveBeenCalled();
    expect(tasks.list).not.toHaveBeenCalled();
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

describe('TodayController', () => {
  it('passes the farm on', async () => {
    const today = { today: vi.fn(async () => 'answer') };
    const c = new TodayController(today as unknown as TodayService);
    await expect(c.get(owner)).resolves.toBe('answer');
    expect(today.today).toHaveBeenCalledWith(owner);
  });
});
