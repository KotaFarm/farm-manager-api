import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HarvestsService } from './harvests.service';
import { PublicHarvestQueryDto } from './dto/harvest.dto';

/** Public, unauthenticated read for the Harvest Meter. Display fields only. */
@ApiTags('public')
@Controller('public/farms/:slug/harvests')
export class PublicHarvestsController {
  constructor(private readonly harvests: HarvestsService) {}

  @Get()
  list(@Param('slug') slug: string, @Query() q: PublicHarvestQueryDto) {
    return this.harvests.publicListBySlug(slug, q.limit);
  }
}
