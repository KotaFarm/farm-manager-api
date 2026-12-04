import { Controller, Get, Headers, NotFoundException, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiHeader, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { FarmHealthQueryDto } from './dto/farm-health.dto';
import { FarmHealthService } from './farm-health.service';

@ApiTags('farm-health')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('farm-health')
export class FarmHealthController {
  constructor(private readonly health: FarmHealthService) {}

  /** The weekly farm health report Claude writes from the week's photos (default: the latest), and the weeks there are. */
  @Can('field:read')
  @MembersOnly()
  @Get()
  view(@CurrentFarm() farm: FarmContext, @Query() q: FarmHealthQueryDto) {
    return this.health.view(farm, q.week);
  }
}

/** True when `auth` is "Bearer <secret>" (constant-time compare). */
export function cronAllowed(auth: string | undefined, secret: string | undefined): boolean {
  if (!secret || !auth) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(auth);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Called by Vercel cron (vercel.json `crons`), which sends
 * `Authorization: Bearer $CRON_SECRET`. 404 when CRON_SECRET isn't set.
 */
@ApiTags('farm-health')
@Controller('cron')
export class FarmHealthCronController {
  constructor(private readonly health: FarmHealthService) {}

  @ApiExcludeEndpoint()
  @Get('farm-health')
  run(@Headers('authorization') auth: string | undefined) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    if (!cronAllowed(auth, secret)) throw new UnauthorizedException();
    return this.health.runDaily();
  }
}
