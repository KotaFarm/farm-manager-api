import { Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, Put, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { cronAllowed } from '../farm-health/farm-health.controller';
import { WorkerPushDto } from './dto/worker-push.dto';
import { TopUpdatersService } from './top-updaters.service';

/** Last week's top updaters: the trophy on Monday. */
@ApiTags('top-updaters')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('top-updaters')
export class TopUpdatersController {
  constructor(private readonly service: TopUpdatersService) {}

  /**
   * `{ from, to, workers, managers, me, mine }`: last week (India time,
   * Monday `from` to Sunday `to`), the winning worker(s) and Manager(s)
   * (`{ id, name, kind, total, counts: { work, harvest, sale, photo, tree, planting, task } }`;
   * none under 5 counted entries; a tie shares it), for Owners only (else
   * empty: only the winner hears about it), `me` = the caller's own
   * trophy or null, and `mine` = the caller's own week (`{ total, counts }`,
   * null with no entries).
   */
  @Get()
  @Can('field:read')
  get(@CurrentFarm() farm: FarmContext) {
    return this.service.lastWeek(farm);
  }
}

/** A worker's phone for the Monday "your week" message (workers only; members use /push-devices). */
@ApiTags('top-updaters')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('worker-push')
export class WorkerPushController {
  constructor(private readonly service: TopUpdatersService) {}

  /** Register this phone (or move it to this worker). */
  @Put()
  save(@CurrentFarm() farm: FarmContext, @Body() dto: WorkerPushDto) {
    return this.service.saveDevice(farm, dto);
  }

  /** Stop the weekly message to this phone (sign-out). */
  @Delete(':token')
  @HttpCode(204)
  remove(@CurrentFarm() farm: FarmContext, @Param('token') token: string) {
    return this.service.removeDevice(farm, token);
  }
}

/** Vercel cron (vercel.json `crons`, `Authorization: Bearer $CRON_SECRET`; 404 without CRON_SECRET). */
@ApiTags('top-updaters')
@Controller('cron')
export class WeeklyCheerCronController {
  constructor(private readonly service: TopUpdatersService) {}

  /** Monday 9 AM India: each worker's "your week" message. Safe to run again: phones already sent this week are skipped. */
  @ApiExcludeEndpoint()
  @Get('weekly-cheer')
  run(@Headers('authorization') auth: string | undefined) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    if (!cronAllowed(auth, secret)) throw new UnauthorizedException();
    return this.service.cheer();
  }
}
