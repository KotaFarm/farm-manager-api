import { Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { ActivitiesService } from '../activities/activities.service';
import type { ActivityView } from '../activities/activity.view';
import type { HarvestView } from '../harvests/harvest.view';
import { HarvestsService } from '../harvests/harvests.service';
import { PhotoFeedService } from '../photo-feed/photo-feed.service';
import { PlantingsService } from '../plantings/plantings.service';
import { SalesService } from '../sales/sales.service';
import { TasksService, farmDay } from '../tasks/tasks.service';
import { TODAY_UPDATES, todayPeople, toUpdates } from './today.logic';

/** Latest photos in the answer (older apps show a row; a few spare for photos that fail to load). */
export const TODAY_PHOTOS = 8;
/** Photos read for "Latest updates" (one line per entry, so a few entries' worth). */
export const UPDATE_PHOTOS = 20;

/**
 * Everything the owner's Today tab shows that isn't in the records copy,
 * in one answer: this month's harvest and hours, who worked today, tasks,
 * the latest photos and "Latest updates" (`toUpdates`: sales, harvests,
 * today's work, photo updates and task news, newest first). One request instead of seven, so Today opens on
 * one trip to Mumbai and an unchanged answer is a body-less 304. Each part
 * follows the permission of its own endpoint: hours need `hours:read`
 * (else null), tasks `field:write` (else null; the API then still decides
 * which tasks a person sees), planting checks `field:write` (else null);
 * updates leave out sales without `sales:read` and tasks without `field:write`.
 * Days are India days (`farmDay`).
 */
@Injectable()
export class TodayService {
  constructor(
    private readonly harvests: HarvestsService,
    private readonly activities: ActivitiesService,
    private readonly tasks: TasksService,
    private readonly photos: PhotoFeedService,
    private readonly plantings: PlantingsService,
    private readonly sales: SalesService,
  ) {}

  async today(ctx: FarmContext, now = new Date()) {
    const date = farmDay(now);
    const monthStart = `${date.slice(0, 8)}01`;
    const hours = ctx.permissions.includes('hours:read');
    const doer = ctx.permissions.includes('field:write');
    const seller = ctx.permissions.includes('sales:read');
    const [monthHarvest, dayHarvest, monthLabour, dayLabour, tasks, photos, plantings, sales, harvests, lastWork] = await Promise.all([
      this.harvests.report(ctx, { groupBy: 'month', from: monthStart }),
      this.harvests.report(ctx, { groupBy: 'worker', from: date }),
      hours ? this.activities.labourReport(ctx, { groupBy: 'month', from: monthStart }) : null,
      hours ? this.activities.labourReport(ctx, { groupBy: 'worker', from: date }) : null,
      doer ? this.tasks.list(ctx, now) : null,
      this.photos.feed(ctx, {}, UPDATE_PHOTOS),
      this.plantings.nudges(ctx, now),
      seller ? this.sales.recent(ctx, TODAY_UPDATES) : [],
      this.harvests.list(ctx, { limit: TODAY_UPDATES }) as Promise<HarvestView[]>,
      this.activities.list(ctx, { limit: 1 }) as Promise<ActivityView[]>,
    ]);
    const people = todayPeople(dayLabour?.groups ?? [], dayHarvest.groups);
    const newest = lastWork[0];
    const updates = toUpdates({
      today: date,
      sales,
      harvests,
      photos: photos.items,
      tasks: tasks?.data ?? [],
      work: {
        people: hours ? people : [],
        hours: dayLabour?.totals.labourHours ?? 0,
        at: newest && newest.activityDate.toISOString().slice(0, 10) === date ? newest.createdAt : null,
      },
    });
    return {
      date,
      month: { harvestKg: monthHarvest.totals.weightKg, hours: monthLabour?.totals.labourHours ?? null },
      day: {
        hours: dayLabour?.totals.labourHours ?? 0,
        kg: dayHarvest.totals.weightKg,
        people,
      },
      tasks,
      photos: photos.items.slice(0, TODAY_PHOTOS),
      plantings,
      updates,
    };
  }
}
