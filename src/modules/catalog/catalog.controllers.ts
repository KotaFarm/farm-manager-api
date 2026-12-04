import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { showHidden } from '../../common/utils/show-hidden.dto';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { CatalogService } from './catalog.service';
import {
  CatalogQueryDto,
  CreateActivityTypeDto,
  CreateZoneDto,
  UpdateActivityTypeDto,
  UpdateZoneDto,
} from './dto/catalog.dto';

/** Zones: where on the farm work happens. Everyone reads; owners edit. */
@ApiTags('zones')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('zones')
export class ZonesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: CatalogQueryDto) {
    return this.catalog.listZones(farm.farmId, showHidden(q));
  }

  @Post()
  @Can('setup:write')
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateZoneDto) {
    return this.catalog.createZone(farm.farmId, dto);
  }

  @Patch(':id')
  @Can('setup:write')
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateZoneDto,
  ) {
    return this.catalog.updateZone(farm.farmId, id, dto);
  }
}

/** Activity types: what kind of work. Everyone reads; owners edit. */
@ApiTags('activity-types')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('activity-types')
export class ActivityTypesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: CatalogQueryDto) {
    return this.catalog.listActivityTypes(farm.farmId, showHidden(q));
  }

  @Post()
  @Can('setup:write')
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateActivityTypeDto) {
    return this.catalog.createActivityType(farm.farmId, dto);
  }

  @Patch(':id')
  @Can('setup:write')
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateActivityTypeDto,
  ) {
    return this.catalog.updateActivityType(farm.farmId, id, dto);
  }
}
