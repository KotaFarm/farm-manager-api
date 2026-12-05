import { Body, Controller, Delete, Get, Header, Param, Post, Query, UseGuards, HttpCode, Patch, Headers } from '@nestjs/common';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { ActivitiesService } from './activities.service';
import {
  ActivityQueryDto,
  CreateActivityDto,
  UpdateActivityDto,
  ExportQueryDto,
  LabourReportQueryDto,
} from './dto/activity.dto';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IF_MATCH_HEADER, parseIfMatch } from '../../common/http/if-match';


/** The work log. Workers and members both record entries here. */
@ApiTags('activities')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Can('field:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateActivityDto) {
    return this.activities.create(farm, dto);
  }

  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: ActivityQueryDto) {
    return this.activities.list(farm, q);
  }

  /** Spreadsheet download: one row per line of work. */
  @Get('export.csv')
  @Can('field:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="work-log.csv"')
  export(@CurrentFarm() farm: FarmContext, @Query() q: ExportQueryDto) {
    return this.activities.exportCsv(farm, q);
  }

  /** Fix an entry (date, description, lines). Members: any; a worker: only their own, for 24 hours after saving. */
  @Patch(':id')
  @Can('field:write')
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateActivityDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.activities.update(farm, id, dto, parseIfMatch(ifMatch));
  }

  /** Delete a wrong entry. Members: any; a worker: only their own, for 24 hours after saving. */
  @Delete(':id')
  @HttpCode(204)
  @Can('field:write')
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.activities.remove(farm, id);
  }
}

/** Owner analysis over the work log. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('hours:read')
@Controller('reports')
export class ReportsController {
  constructor(private readonly activities: ActivitiesService) {}

  /** Labour-hours by zone, crop, activity type, worker or month. */
  @Get('labour')
  labour(@CurrentFarm() farm: FarmContext, @Query() q: LabourReportQueryDto) {
    return this.activities.labourReport(farm, q);
  }
}
