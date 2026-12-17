import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { TopUpdatersService } from './top-updaters.service';

/** Last week's top updaters: the trophy on Monday. */
@ApiTags('top-updaters')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('top-updaters')
export class TopUpdatersController {
  constructor(private readonly service: TopUpdatersService) {}

  /**
   * `{ from, to, workers, managers, me }`: last week (India time, Monday
   * `from` to Sunday `to`), the winning worker(s) and Manager(s)
   * (`{ id, name, kind, total, counts: { work, harvest, sale, photo, tree, planting, task } }`;
   * none under 5 counted entries; a tie shares it), for Owners only (else
   * empty: only the winner hears about it), and `me` = the caller's own
   * trophy or null.
   */
  @Get()
  @Can('field:read')
  get(@CurrentFarm() farm: FarmContext) {
    return this.service.lastWeek(farm);
  }
}
