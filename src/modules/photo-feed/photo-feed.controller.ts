import { Body, Controller, Get, Headers, NotFoundException, Param, Patch, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { cronAllowed } from '../farm-health/farm-health.controller';
import { PhotoFeedQueryDto, PhotoLabelDto, PhotoSearchDto } from './dto/photo-feed.dto';
import { PhotoAiService } from './photo-ai.service';
import { PhotoFeedService } from './photo-feed.service';
import { PhotoLabelsService } from './photo-labels.service';
import { FARM_HEADER } from '../../common/http/farm-header';

@ApiTags('photo-feed')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('photo-feed')
export class PhotoFeedController {
  constructor(
    private readonly feed: PhotoFeedService,
    private readonly labels: PhotoLabelsService,
  ) {}

  /** Latest photos from work, harvests, plantings and tree checks (default: the last 30 days). Workers see only their own. */
  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: PhotoFeedQueryDto) {
    return this.feed.feed(farm, q);
  }

  /** Photos of any age by label: words, crop, place, month, starred. `{ items, total, nextCursor }`, newest day first; `total` on the first page only. */
  @Can('field:read')
  @MembersOnly()
  @Get('search')
  search(@CurrentFarm() farm: FarmContext, @Query() q: PhotoSearchDto) {
    return this.feed.search(farm, q);
  }

  /** What there is to browse: crops and places with photos (most photos first), months, and the starred ones. */
  @Can('field:read')
  @MembersOnly()
  @Get('albums')
  albums(@CurrentFarm() farm: FarmContext) {
    return this.labels.albums(farm);
  }

  /** Fix a photo's crop or place, or star it. `id` as in the feed ("work:12"). Answers the photo's labels now. */
  @Can('field:write')
  @MembersOnly()
  @Patch(':id/labels')
  label(@CurrentFarm() farm: FarmContext, @Param('id') id: string, @Body() dto: PhotoLabelDto) {
    return this.labels.update(farm, id, dto);
  }
}

/** Called by Vercel cron (vercel.json `crons`) with `Authorization: Bearer $CRON_SECRET`. 404 when CRON_SECRET isn't set. */
@ApiTags('photo-feed')
@Controller('cron')
export class PhotoLabelsCronController {
  constructor(private readonly ai: PhotoAiService) {}

  @ApiExcludeEndpoint()
  @Get('photo-labels')
  run(@Headers('authorization') auth: string | undefined) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    if (!cronAllowed(auth, secret)) throw new UnauthorizedException();
    return this.ai.run();
  }
}
