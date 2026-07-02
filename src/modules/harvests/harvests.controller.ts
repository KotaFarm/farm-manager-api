import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { HarvestsService } from './harvests.service';
import { CreateHarvestDto } from './dto/create-harvest.dto';
import { HarvestQueryDto } from './dto/harvest-query.dto';

@ApiTags('harvests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('harvests')
export class HarvestsController {
  constructor(private readonly harvests: HarvestsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateHarvestDto) {
    return this.harvests.create(user, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: HarvestQueryDto) {
    return this.harvests.listForCurrentFarm(user, q.limit);
  }
}
