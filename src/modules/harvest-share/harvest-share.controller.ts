import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { HarvestShareAnswerDto, HarvestShareDto, HarvestShareSavedDto, HarvestShareStatusDto } from './dto/harvest-share.dto';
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

  /** Saved reports, newest first, with fresh links to their pictures. */
  @Get('saved')
  @ApiOkResponse({ type: HarvestShareSavedDto, isArray: true })
  saved(@CurrentFarm() farm: FarmContext) {
    return this.share.saved(farm);
  }

  /** Delete a saved report and its picture. */
  @Delete('saved/:id')
  @HttpCode(204)
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.share.remove(farm, id);
  }

  /** Make the report picture for `from`–`to` (counts against the farm's reports this week). */
  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: HarvestShareAnswerDto })
  create(@CurrentFarm() farm: FarmContext, @Body() dto: HarvestShareDto) {
    return this.share.create(farm, dto);
  }
}
