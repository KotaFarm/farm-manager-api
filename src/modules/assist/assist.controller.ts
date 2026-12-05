import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { FarmContext } from '../../common/auth/principal';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import { FARM_HEADER } from '../../common/http/farm-header';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { AssistService } from './assist.service';
import { AssistStatusDto, HarvestPhotoDto, HarvestPhotoReadDto, TellWorkDto, WorkReadDto } from './dto/assist.dto';

/** Claude fills in forms for Owners and Managers (they still check and save). */
@ApiTags('assist')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('assist')
export class AssistController {
  constructor(private readonly assist: AssistService) {}

  /** Whether the help is on for this farm (the app shows its buttons only then). */
  @Can('field:write')
  @MembersOnly()
  @Get()
  @ApiOkResponse({ type: AssistStatusDto })
  status(@CurrentFarm() farm: FarmContext) {
    return this.assist.status(farm);
  }

  /** Read a harvest photo (scale with the produce): the weight and the crop, for the harvest form. Nothing is saved. */
  @Can('field:write')
  @MembersOnly()
  @Post('harvest-photo')
  @HttpCode(200)
  @ApiOkResponse({ type: HarvestPhotoReadDto })
  harvestPhoto(@CurrentFarm() farm: FarmContext, @Body() dto: HarvestPhotoDto) {
    return this.assist.harvestPhoto(farm, { data: dto.image, mediaType: dto.mediaType });
  }

  /** "Tell the app": what someone said or typed about the work, as the work form's fields. Nothing is saved. */
  @Can('field:write')
  @MembersOnly()
  @Post('tell-work')
  @HttpCode(200)
  @ApiOkResponse({ type: WorkReadDto })
  tellWork(@CurrentFarm() farm: FarmContext, @Body() dto: TellWorkDto) {
    return this.assist.tellWork(farm, dto.text);
  }
}
