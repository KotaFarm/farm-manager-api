import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { Can } from '../../common/decorators/can.decorator';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { RecordsQueryDto } from './records.dto';
import { RecordsService } from './records.service';
import { FARM_HEADER } from '../../common/http/farm-header';

/** One-trip copy of the owner's records, for phones on slow internet. */
@ApiTags('records')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('sales:read', 'field:read')
@Controller('records')
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  /**
   * Sales, customers, plantings, trees, tree checks, crops, zones and (Owners and Managers) expenses
   * together. Send the last answer's `at` as `since` to get only what
   * changed (`full: false`, plus `deleted` ids).
   */
  @Get()
  snapshot(@CurrentFarm() farm: FarmContext, @Query() q: RecordsQueryDto) {
    return this.records.snapshot(farm, q.since);
  }
}
