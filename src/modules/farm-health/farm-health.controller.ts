import { Controller, Get, Headers, NotFoundException, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiHeader, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { FarmHealthQueryDto, FarmReviewRunDto } from './dto/farm-health.dto';
import { FarmHealthService } from './farm-health.service';
import { FarmReviewService } from './farm-review.service';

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

@ApiTags('farm-health')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('farm-review')
export class FarmReviewController {
  constructor(private readonly review: FarmReviewService) {}

  /**
   * The latest farm review Claude wrote from all the farm's records and photos
   * (monthly): headline, sections, one line per crop, recommendations. Owners
   * and Managers only. `review` is null before the first one.
   */
  @Can('field:write')
  @MembersOnly()
  @Get()
  view(@CurrentFarm() farm: FarmContext) {
    return this.review.view(farm);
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
  constructor(
    private readonly health: FarmHealthService,
    private readonly review: FarmReviewService,
  ) {}

  @ApiExcludeEndpoint()
  @Get('farm-health')
  run(@Headers('authorization') auth: string | undefined) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    if (!cronAllowed(auth, secret)) throw new UnauthorizedException();
    return this.health.runDaily();
  }

  /** The monthly farm review (daily; does nothing once the month's review is in). A run by hand may pass `maxUsd`, `perEntry`, `force=1`. */
  @ApiExcludeEndpoint()
  @Get('farm-review')
  runReview(@Headers('authorization') auth: string | undefined, @Query() q: FarmReviewRunDto) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    if (!cronAllowed(auth, secret)) throw new UnauthorizedException();
    return this.review.run({ maxUsd: q.maxUsd, perEntry: q.perEntry, force: q.force === '1' });
  }
}
