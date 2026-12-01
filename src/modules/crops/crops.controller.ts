import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { CropsService } from './crops.service';

/** The farm's crops. Workers and members both read them (harvest crop tiles). */
@ApiTags('crops')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm). Ignored for workers.',
})
@UseGuards(FarmAccessGuard)
@Controller('crops')
export class CropsController {
  constructor(private readonly crops: CropsService) {}

  /** Active crops, A–Z, with their Hindi names. */
  @Get()
  list(@CurrentFarm() farm: FarmContext) {
    return this.crops.list(farm.farmId);
  }
}
