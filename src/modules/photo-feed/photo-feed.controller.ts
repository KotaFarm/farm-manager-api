import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { PhotoFeedQueryDto } from './dto/photo-feed.dto';
import { PhotoFeedService } from './photo-feed.service';
import { FARM_HEADER } from '../../common/http/farm-header';

@ApiTags('photo-feed')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('photo-feed')
export class PhotoFeedController {
  constructor(private readonly feed: PhotoFeedService) {}

  /** Latest photos from work, harvests, plantings and tree checks (default: the last 30 days). Workers see only their own. */
  @Can('field:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext, @Query() q: PhotoFeedQueryDto) {
    return this.feed.feed(farm, q);
  }
}
