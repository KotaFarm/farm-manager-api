import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HarvestsService } from './harvests.service';
import { HarvestQueryDto } from './dto/harvest-query.dto';

/** Public, unauthenticated read for the Harvest Meter. Display fields only. */
@ApiTags('public')
@Controller('public/farms/:slug/harvests')
export class PublicHarvestsController {
  constructor(private readonly harvests: HarvestsService) {}

  @Get()
  list(@Param('slug') slug: string, @Query() q: HarvestQueryDto) {
    return this.harvests.publicListBySlug(slug, q.limit);
  }
}
