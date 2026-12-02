import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { CropsService } from './crops.service';
import { CreateCropDto, CropQueryDto, UpdateCropDto } from './dto/crop.dto';

/**
 * The farm's crops. Workers and members both read them (harvest crop tiles);
 * Owners and Managers (field:write, members only) add, rename, hide and delete.
 */
@ApiTags('crops')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Farm-Id',
  required: false,
  description: 'Members: farm this request is for (defaults to your primary farm). Ignored for workers.',
})
@UseGuards(FarmAccessGuard)
@Controller('crops')
export class CropsController {
  constructor(private readonly crops: CropsService) {}

  /** Active crops, A–Z, with their Hindi names. `?all=true` (members only): hidden ones too, with `active` and `uses`. */
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q?: CropQueryDto) {
    return q?.all && farm.principal.kind !== 'worker' ? this.crops.listAll(farm.farmId) : this.crops.list(farm.farmId);
  }

  /** Add a crop. 409 if the name (or one of its aliases) is already on the list. */
  @Post()
  @Can('field:write')
  @MembersOnly()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateCropDto) {
    return this.crops.create(farm.farmId, dto);
  }

  /** Rename, change the Hindi name or category, hide (`active: false`) or show again. */
  @Patch(':id')
  @Can('field:write')
  @MembersOnly()
  update(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateCropDto) {
    return this.crops.update(farm.farmId, id, dto);
  }

  /** Remove: deleted if no record uses it, otherwise hidden. Answers `{ removed: 'deleted' | 'hidden' }`. */
  @Delete(':id')
  @Can('field:write')
  @MembersOnly()
  remove(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.crops.remove(farm.farmId, id);
  }
}
