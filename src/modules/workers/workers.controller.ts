import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { WorkersService } from './workers.service';
import { CreateWorkerDto, InviteWorkerDto, UpdateWorkerDto } from './dto/worker.dto';

/**
 * Owner screens: manage the farm's workers and the phone join code.
 * People with team:write (Owner, Admin) manage workers; team:read sees them and the farm code;
 * replacing the code (the old one stops working) is a team:write change too.
 */
@ApiTags('workers')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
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

  /**
   * People & roles → Worker: give a worker a Gmail (an existing worker, or a
   * new one with no PIN) so they sign in with Google straight into their
   * worker account.
   */
  @Post('invite')
  invite(@CurrentFarm() farm: FarmContext, @Body() dto: InviteWorkerDto) {
    return this.workers.invite(farm.farmId, dto);
  }

  @Patch(':id')
  update(
    @CurrentFarm() farm: FarmContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkerDto,
  ) {
    return this.workers.update(farm.farmId, id, dto);
  }

  /**
   * Owner's "View as Worker": a read-only, one-hour login as this worker so
   * the Owner sees the worker screens as they do. Every change made with it
   * is refused (403 PREVIEW_ONLY). Owners only (setup:write).
   */
  @Can('setup:write')
  @MembersOnly()
  @Post(':id/preview')
  @HttpCode(200)
  preview(@CurrentFarm() farm: FarmContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.workers.preview(farm, id);
  }

  /**
   * The code workers type once to connect a new phone to this farm: for
   * those who manage workers or record field work (they set up workers'
   * phones), not for a Viewer, who only looks.
   */
  @Can('team:write', 'field:write')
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
