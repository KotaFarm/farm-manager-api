import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards, HttpCode, Headers } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { HarvestsService } from './harvests.service';
import {
  CreateHarvestDto,
  FarmHarvestsQueryDto,
  HarvestExportQueryDto,
  HarvestQueryDto,
  HarvestReportQueryDto,
  UpdateHarvestDto,
} from './dto/harvest.dto';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IF_MATCH_HEADER, parseIfMatch } from '../../common/http/if-match';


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

  /**
   * Everyone's harvests of the last few farm days, workers included, so
   * nobody enters the same picking twice. Read only for others' entries;
   * no notes. `mine` marks the caller's own.
   */
  @Can('field:read')
  @Get('farm')
  farm(@CurrentFarm() farm: FarmContext, @Query() q: FarmHarvestsQueryDto) {
    return this.harvests.farmRecent(farm, q.days);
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
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateHarvestDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.harvests.update(farm, id, dto, parseIfMatch(ifMatch));
  }

  /** Members delete any harvest; a worker only their own, for 24 hours after saving. */
  @Delete(':id')
  @HttpCode(204)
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

  /** Each crop's kilograms per calendar month (all time) and its best months. */
  @Get('harvest-months')
  harvestMonths(@CurrentFarm() farm: FarmContext) {
    return this.harvests.months(farm);
  }
}
