import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PublicService } from './public.service';
import { PublicHarvestListQueryDto, PublicHarvestSummaryQueryDto } from './dto/public.dto';

/**
 * Edge and browsers may keep an answer 5 minutes (stale for 10 more while
 * a fresh one is fetched). Public data changes a few times a day at most.
 */
export const PUBLIC_CACHE = 'public, max-age=300, s-maxage=300, stale-while-revalidate=600';

/**
 * Public, read-only, no sign-in. Any website may call it from a browser
 * (CORS `*`, see src/common/http/cors.ts). Display fields only.
 */
@ApiTags('public')
@Controller('public/farms/:slug')
export class PublicController {
  constructor(private readonly svc: PublicService) {}

  /** The farm's name and since when harvests are logged. */
  @Get()
  @Header('Cache-Control', PUBLIC_CACHE)
  farm(@Param('slug') slug: string) {
    return this.svc.farm(slug);
  }

  /** Harvest totals by crop or month; all-time totals include the pre-tracking baseline. */
  @Get('harvest-summary')
  @Header('Cache-Control', PUBLIC_CACHE)
  harvestSummary(@Param('slug') slug: string, @Query() q: PublicHarvestSummaryQueryDto) {
    return this.svc.harvestSummary(slug, q);
  }

  /** Harvests, newest first: `{ data, nextCursor }`. */
  @Get('harvests')
  @Header('Cache-Control', PUBLIC_CACHE)
  harvests(@Param('slug') slug: string, @Query() q: PublicHarvestListQueryDto) {
    return this.svc.harvests(slug, q);
  }

  /** The farm's crops in use. */
  @Get('crops')
  @Header('Cache-Control', PUBLIC_CACHE)
  crops(@Param('slug') slug: string) {
    return this.svc.crops(slug);
  }
}
