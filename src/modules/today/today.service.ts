import { Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { ActivitiesService } from '../activities/activities.service';
import { HarvestsService } from '../harvests/harvests.service';
import { PhotoFeedService } from '../photo-feed/photo-feed.service';
import { PlantingsService } from '../plantings/plantings.service';
import { TasksService, farmDay } from '../tasks/tasks.service';
import { todayPeople } from './today.logic';

/** Latest photos on Today (it shows a row; a few spare for photos that fail to load). */
export const TODAY_PHOTOS = 8;

/**
 * Everything the owner's Today tab shows that isn't in the records copy,
 * in one answer: this month's harvest and hours, who worked today, tasks
 * and the latest photos. One request instead of seven, so Today opens on
 * one trip to Mumbai and an unchanged answer is a body-less 304. Each part
 * follows the permission of its own endpoint: hours need `hours:read`
 * (else null), tasks `field:write` (else null; the API then still decides
 * which tasks a person sees), planting checks `field:write` (else null).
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
  ) {}

  async today(ctx: FarmContext, now = new Date()) {
    const date = farmDay(now);
    const monthStart = `${date.slice(0, 8)}01`;
    const hours = ctx.permissions.includes('hours:read');
    const doer = ctx.permissions.includes('field:write');
    const [monthHarvest, dayHarvest, monthLabour, dayLabour, tasks, photos, plantings] = await Promise.all([
      this.harvests.report(ctx, { groupBy: 'month', from: monthStart }),
      this.harvests.report(ctx, { groupBy: 'worker', from: date }),
      hours ? this.activities.labourReport(ctx, { groupBy: 'month', from: monthStart }) : null,
      hours ? this.activities.labourReport(ctx, { groupBy: 'worker', from: date }) : null,
      doer ? this.tasks.list(ctx, now) : null,
      this.photos.feed(ctx, {}, TODAY_PHOTOS),
      this.plantings.nudges(ctx, now),
    ]);
    return {
      date,
      month: { harvestKg: monthHarvest.totals.weightKg, hours: monthLabour?.totals.labourHours ?? null },
      day: {
        hours: dayLabour?.totals.labourHours ?? 0,
        kg: dayHarvest.totals.weightKg,
        people: todayPeople(dayLabour?.groups ?? [], dayHarvest.groups),
      },
      tasks,
      photos: photos.items,
      plantings,
    };
  }
}
