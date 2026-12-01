import { Body, Controller, Get, Header, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { ActivitiesService } from './activities.service';
import {
  ActivityQueryDto,
  CreateActivityDto,
  ExportQueryDto,
  LabourReportQueryDto,
} from './dto/activity.dto';

const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm). Ignored for workers.',
};

/** The work log. Workers and members both record entries here. */
@ApiTags('activities')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Can('work:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateActivityDto) {
    return this.activities.create(farm, dto);
  }

  @Can('work:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: ActivityQueryDto) {
    return this.activities.list(farm, q);
  }

  /** Spreadsheet download: one row per line of work. */
  @Get('export.csv')
  @Can('reports:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="work-log.csv"')
  export(@CurrentFarm() farm: FarmContext, @Query() q: ExportQueryDto) {
    return this.activities.exportCsv(farm, q);
  }
}

/** Owner analysis over the work log. */
@ApiTags('reports')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('reports:read')
@Controller('reports')
export class ReportsController {
  constructor(private readonly activities: ActivitiesService) {}

  /** Labour-hours by zone, crop, activity type, worker or month. */
  @Get('labour')
  labour(@CurrentFarm() farm: FarmContext, @Query() q: LabourReportQueryDto) {
    return this.activities.labourReport(farm, q);
  }
}
