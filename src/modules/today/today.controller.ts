import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { TodayService } from './today.service';

/** The owner's Today tab in one request. */
@ApiTags('today')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('today')
export class TodayController {
  constructor(private readonly today: TodayService) {}

  /**
   * `{ date, month: { harvestKg, hours }, day: { hours, kg, people }, tasks, photos }`:
   * this month's totals, who worked today, tasks (people who add field
   * work; else null) and the latest photos. `hours` is null without access
   * to hours.
   */
  @Get()
  @Can('field:read')
  @MembersOnly()
  get(@CurrentFarm() farm: FarmContext) {
    return this.today.today(farm);
  }
}
