import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { HarvestsService } from './harvests.service';
import {
  CreateHarvestDto,
  HarvestExportQueryDto,
  HarvestQueryDto,
  HarvestReportQueryDto,
  UpdateHarvestDto,
} from './dto/harvest.dto';

const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm). Ignored for workers.',
};

/** Harvests. Workers and members both record them; owners fix and analyse. */
@ApiTags('harvests')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('harvests')
export class HarvestsController {
  constructor(private readonly harvests: HarvestsService) {}

  @Can('harvests:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateHarvestDto) {
    return this.harvests.create(farm, dto);
  }

  @Can('harvests:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: HarvestQueryDto) {
    return this.harvests.list(farm, q);
  }

  /** Spreadsheet download: one row per harvest. */
  @Get('export.csv')
  @Can('reports:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="harvests.csv"')
  export(@CurrentFarm() farm: FarmContext, @Query() q: HarvestExportQueryDto) {
    return this.harvests.exportCsv(farm, q);
  }

  @Patch(':id')
  @Can('harvests:write')
  @MembersOnly()
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateHarvestDto,
  ) {
    return this.harvests.update(farm, id, dto);
  }

  @Delete(':id')
  @Can('harvests:write')
  @MembersOnly()
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.harvests.remove(farm, id);
  }
}

/** Owner analysis over harvests. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('reports:read')
@Controller('reports')
export class HarvestReportsController {
  constructor(private readonly harvests: HarvestsService) {}

  /** Kilograms by crop, month, grade or worker. */
  @Get('harvest')
  harvest(@CurrentFarm() farm: FarmContext, @Query() q: HarvestReportQueryDto) {
    return this.harvests.report(farm, q);
  }
}
