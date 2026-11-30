import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { WorkersService } from './workers.service';
import { CreateWorkerDto, UpdateWorkerDto } from './dto/worker.dto';

/** Owner screens: manage the farm's workers and the phone join code. */
@ApiTags('workers')
@ApiBearerAuth()
@UseGuards(FarmAccessGuard)
@Roles('admin')
@Controller('workers')
export class WorkersController {
  constructor(private readonly workers: WorkersService) {}

  @Get()
  list(@CurrentFarm() farm: FarmContext) {
    return this.workers.list(farm.farmId);
  }

  @Post()
  create(@CurrentFarm() farm: FarmContext, @Body() dto: CreateWorkerDto) {
    return this.workers.create(farm.farmId, dto);
  }

  @Patch(':id')
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkerDto,
  ) {
    return this.workers.update(farm.farmId, id, dto);
  }

  /** New code for setting up farm phones. Shown once — write it down. */
  @Post('join-code')
  regenerateJoinCode(@CurrentFarm() farm: FarmContext) {
    return this.workers.regenerateJoinCode(farm.farmId);
  }
}
