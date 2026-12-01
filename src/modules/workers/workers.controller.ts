import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { WorkersService } from './workers.service';
import { CreateWorkerDto, UpdateWorkerDto } from './dto/worker.dto';

/**
 * Owner screens: manage the farm's workers and the phone join code.
 * People with team:write (Owner by default) manage workers; team:read sees them and the farm code;
 * replacing the code (the old one stops working) is a team:write change too.
 */
@ApiTags('workers')
@ApiBearerAuth()
@UseGuards(FarmAccessGuard)
@Can('team:write')
@Controller('workers')
export class WorkersController {
  constructor(private readonly workers: WorkersService) {}

  @Can('team:read')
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

  /** The code workers type once to connect a new phone to this farm. */
  @Can('team:read')
  @Get('join-code')
  getJoinCode(@CurrentFarm() farm: FarmContext) {
    return this.workers.getJoinCode(farm.farmId);
  }

  /** Replace the farm code. The old code stops working. */
  @Post('join-code')
  regenerateJoinCode(@CurrentFarm() farm: FarmContext) {
    return this.workers.regenerateJoinCode(farm.farmId);
  }
}
