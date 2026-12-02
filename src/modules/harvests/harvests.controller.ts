import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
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

  @Can('field:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateHarvestDto) {
    return this.harvests.create(farm, dto);
  }

  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: HarvestQueryDto) {
    return this.harvests.list(farm, q);
  }

  /** Spreadsheet download: one row per harvest. */
  @Get('export.csv')
  @Can('field:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="harvests.csv"')
  export(@CurrentFarm() farm: FarmContext, @Query() q: HarvestExportQueryDto) {
    return this.harvests.exportCsv(farm, q);
  }

  /** Members fix any harvest; a worker only their own, for 24 hours after saving. */
  @Patch(':id')
  @Can('field:write')
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateHarvestDto,
  ) {
    return this.harvests.update(farm, id, dto);
  }

  /** Members delete any harvest; a worker only their own, for 24 hours after saving. */
  @Delete(':id')
  @Can('field:write')
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.harvests.remove(farm, id);
  }
}

/** Owner analysis over harvests. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('field:read')
@Controller('reports')
export class HarvestReportsController {
  constructor(private readonly harvests: HarvestsService) {}

  /** Kilograms by crop, month, grade or worker. */
  @Get('harvest')
  harvest(@CurrentFarm() farm: FarmContext, @Query() q: HarvestReportQueryDto) {
    return this.harvests.report(farm, q);
  }
}
