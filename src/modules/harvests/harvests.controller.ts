import { Body, Controller, Get, Headers, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { HarvestsService } from './harvests.service';
import { CreateHarvestDto } from './dto/create-harvest.dto';
import { HarvestQueryDto } from './dto/harvest-query.dto';

const FARM_HEADER = {
  name: 'X-Farm-Id',
  required: false,
  description: 'Farm this request is for. Defaults to your primary farm.',
};

@ApiTags('harvests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('harvests')
export class HarvestsController {
  constructor(private readonly harvests: HarvestsService) {}

  @Post()
  @ApiHeader(FARM_HEADER)
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateHarvestDto,
    @Headers('x-farm-id') farmId?: string,
  ) {
    return this.harvests.create(user, dto, farmId);
  }

  @Get()
  @ApiHeader(FARM_HEADER)
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: HarvestQueryDto,
    @Headers('x-farm-id') farmId?: string,
  ) {
    return this.harvests.listForFarm(user, farmId, q.limit);
  }
}
