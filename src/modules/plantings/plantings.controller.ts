import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards, HttpCode, Headers } from '@nestjs/common';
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
import { FARM_HEADER } from '../../common/http/farm-header';
import { IF_MATCH_HEADER, parseIfMatch } from '../../common/http/if-match';


/** Sowings and transplantings. Workers and members record; owners fix. */
@ApiTags('plantings')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('plantings')
export class PlantingsController {
  constructor(private readonly plantings: PlantingsService) {}

  @Can('field:write')
  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreatePlantingDto) {
    return this.plantings.createPlanting(farm, dto);
  }

  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: PlantingQueryDto) {
    return this.plantings.listPlantings(farm, q);
  }

  @Patch(':id')
  @Can('field:write')
  @MembersOnly()
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdatePlantingDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.plantings.updatePlanting(farm, id, dto, parseIfMatch(ifMatch));
  }

  @Delete(':id')
  @HttpCode(204)
  @Can('field:write')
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
  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: TreeQueryDto) {
    return this.plantings.listTrees(farm, q);
  }

  @Post()
  @Can('field:write')
  @MembersOnly()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateTreeDto) {
    return this.plantings.createTree(farm, dto);
  }

  @Patch(':id')
  @Can('field:write')
  @MembersOnly()
  @ApiHeader(IF_MATCH_HEADER)
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', IdParamPipe) id: string,
    @Body() dto: UpdateTreeDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.plantings.updateTree(farm, id, dto, parseIfMatch(ifMatch));
  }

  /** A tree's checks, newest first. */
  @Can('field:read')
  @Get(':id/checks')
  checks(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.plantings.listChecks(farm, id);
  }

  @Can('field:write')
  @Post(':id/checks')
  addCheck(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: CreateTreeCheckDto) {
    return this.plantings.createCheck(farm, id, dto);
  }
}
