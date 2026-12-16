import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { HarvestShareAnswerDto, HarvestShareDto, HarvestShareStatusDto } from './dto/harvest-share.dto';
import { HarvestShareService } from './harvest-share.service';

/** A shareable picture of a date range's harvests, for Owners and Managers. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('field:write')
@MembersOnly()
@Controller('reports/harvest-share')
export class HarvestShareController {
  constructor(private readonly share: HarvestShareService) {}

  /** Reports made and left this week. */
  @Get()
  @ApiOkResponse({ type: HarvestShareStatusDto })
  status(@CurrentFarm() farm: FarmContext) {
    return this.share.status(farm);
  }

  /** Make the report picture for `from`–`to` (counts against the farm's reports this week). */
  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: HarvestShareAnswerDto })
  create(@CurrentFarm() farm: FarmContext, @Body() dto: HarvestShareDto) {
    return this.share.create(farm, dto);
  }
}
