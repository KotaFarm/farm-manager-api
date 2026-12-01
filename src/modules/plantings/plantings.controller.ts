import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { PlantingsService } from './plantings.service';
import {
  CreatePlantingDto,
  CreateTreeCheckDto,
  CreateTreeDto,
  PlantingQueryDto,
  TreeQueryDto,
  UpdatePlantingDto,
  UpdateTreeDto,
} from './dto/planting.dto';

const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm). Ignored for workers.',
};

/** Sowings and transplantings. Workers and members record; owners fix. */
@ApiTags('plantings')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('plantings')
export class PlantingsController {
  constructor(private readonly plantings: PlantingsService) {}

  @Can('plantings:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreatePlantingDto) {
    return this.plantings.createPlanting(farm, dto);
  }

  @Can('plantings:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: PlantingQueryDto) {
    return this.plantings.listPlantings(farm, q);
  }

  @Patch(':id')
  @Can('plantings:write')
  @MembersOnly()
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdatePlantingDto) {
    return this.plantings.updatePlanting(farm, id, dto);
  }

  @Delete(':id')
  @Can('plantings:write')
  @MembersOnly()
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.plantings.removePlanting(farm, id);
  }
}

/** Tagged trees and their progress checks. */
@ApiTags('trees')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('trees')
export class TreesController {
  constructor(private readonly plantings: PlantingsService) {}

  /** Every tagged tree, by tag, with its health and last check date. */
  @Can('trees:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: TreeQueryDto) {
    return this.plantings.listTrees(farm, q);
  }

  @Post()
  @Can('trees:write')
  @MembersOnly()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateTreeDto) {
    return this.plantings.createTree(farm, dto);
  }

  @Patch(':id')
  @Can('trees:write')
  @MembersOnly()
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateTreeDto) {
    return this.plantings.updateTree(farm, id, dto);
  }

  /** A tree's checks, newest first. */
  @Can('trees:read')
  @Get(':id/checks')
  checks(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.plantings.listChecks(farm, id);
  }

  @Can('trees:write')
  @Post(':id/checks')
  addCheck(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: CreateTreeCheckDto) {
    return this.plantings.createCheck(farm, id, dto);
  }
}
