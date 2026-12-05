import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiErrorDto } from '../../common/http/api-error.dto';
import { PartnerKeyGuard } from './partner-key.guard';
import {
  PublicAvailabilityListDto,
  PublicCropListDto,
  PublicFarmDto,
  PublicHarvestPageDto,
  PublicHarvestSummaryDto,
  PublicTreeListDto,
} from './dto/public-responses.dto';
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
@ApiHeader({
  name: 'X-Api-Key',
  required: false,
  description: 'Optional partner key (ask the farm for one): a higher rate limit. It never unlocks more data.',
})
@ApiNotFoundResponse({ type: ApiErrorDto, description: 'No public farm with this short name.' })
@ApiBadRequestResponse({ type: ApiErrorDto, description: 'A query value is not valid (code VALIDATION).' })
@ApiUnauthorizedResponse({ type: ApiErrorDto, description: 'X-Api-Key was sent but is unknown, revoked or for another farm (code BAD_API_KEY).' })
@ApiTooManyRequestsResponse({ type: ApiErrorDto, description: 'Too many calls; wait for Retry-After seconds (code RATE_LIMITED).' })
@UseGuards(PartnerKeyGuard)
@Controller('public/farms/:slug')
export class PublicController {
  constructor(private readonly svc: PublicService) {}

  /** The farm's name and since when harvests are logged. */
  @Get()
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicFarmDto })
  farm(@Param('slug') slug: string) {
    return this.svc.farm(slug);
  }

  /** Harvest totals by crop or month; all-time totals include the pre-tracking baseline. */
  @Get('harvest-summary')
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicHarvestSummaryDto })
  harvestSummary(@Param('slug') slug: string, @Query() q: PublicHarvestSummaryQueryDto) {
    return this.svc.harvestSummary(slug, q);
  }

  /** Harvests, newest first: `{ data, nextCursor }`. */
  @Get('harvests')
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicHarvestPageDto })
  harvests(@Param('slug') slug: string, @Query() q: PublicHarvestListQueryDto) {
    return this.svc.harvests(slug, q);
  }

  /** The farm's crops in use. */
  @Get('crops')
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicCropListDto })
  crops(@Param('slug') slug: string) {
    return this.svc.crops(slug);
  }

  /** What's for sale now: per crop AVAILABLE, LOW or UNAVAILABLE (never kilograms or sales). */
  @Get('availability')
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicAvailabilityListDto })
  availability(@Param('slug') slug: string) {
    return this.svc.availability(slug);
  }

  /** Tagged trees with their checks and photos, newest check first. */
  @Get('trees')
  @Header('Cache-Control', PUBLIC_CACHE)
  @ApiOkResponse({ type: PublicTreeListDto })
  trees(@Param('slug') slug: string) {
    return this.svc.trees(slug);
  }
}
