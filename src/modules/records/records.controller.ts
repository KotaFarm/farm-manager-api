import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { Can } from '../../common/decorators/can.decorator';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { RecordsService } from './records.service';

/** One-trip copy of the owner's records, for phones on slow internet. */
@ApiTags('records')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Farm-Id', required: false, description: 'Farm this request is for (defaults to your primary farm).' })
@UseGuards(FarmAccessGuard)
@Can('sales', 'plantings', 'reports', 'setup.manage')
@Controller('records')
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  /** Sales, customers, plantings, trees, tree checks, crops and zones together. */
  @Get()
  snapshot(@CurrentFarm() farm: FarmContext) {
    return this.records.snapshot(farm);
  }
}
