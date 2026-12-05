import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { UsageBatchDto, UsageQueryDto, UsageSummaryDto } from './dto/usage.dto';
import { UsageService } from './usage.service';

/**
 * App use, for the Owner to learn how the app is used: every signed-in
 * phone (members and workers) sends screen visits and actions; only
 * people who manage setup (Owners) read the summary.
 */
@ApiTags('usage')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('usage')
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  /** Save a batch of screen visits and actions from this phone. */
  @Post()
  @HttpCode(204)
  record(@CurrentFarm() farm: FarmContext, @Body() dto: UsageBatchDto) {
    return this.usage.record(farm, dto);
  }

  /** Who used the app, and which screens and actions (Owners). */
  @Can('setup:write')
  @MembersOnly()
  @Get()
  @ApiOkResponse({ type: UsageSummaryDto })
  summary(@CurrentFarm() farm: FarmContext, @Query() q: UsageQueryDto) {
    return this.usage.summary(farm, q.days);
  }
}
