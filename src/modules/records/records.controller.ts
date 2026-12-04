import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { Can } from '../../common/decorators/can.decorator';
import { FarmAccessGuard } from '../access/farm-access.guard';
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

  /** Sales, customers, plantings, trees, tree checks, crops and zones together. */
  @Get()
  snapshot(@CurrentFarm() farm: FarmContext) {
    return this.records.snapshot(farm);
  }
}
