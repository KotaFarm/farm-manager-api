import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { CreateFarmDto, UpdateFarmProfileDto } from './dto/farm-setup.dto';
import { FarmSetupService } from './farm-setup.service';

@ApiTags('farms')
@ApiBearerAuth()
@Controller('farms')
export class FarmSetupController {
  constructor(private readonly setup: FarmSetupService) {}

  /**
   * Set up a new farm. Any Google sign-in may (up to 3 farms each); the
   * caller becomes its Owner. Starts with the usual work types plus the
   * fields and crops sent. Answers like one entry of GET /v1/farms.
   */
  @Post()
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateFarmDto) {
    return this.setup.create(user, dto);
  }

  /** Whether a new farm can be set up right now: `{ open: boolean }`. Any Google sign-in. */
  @Get('signup')
  @UseGuards(JwtAuthGuard)
  signup() {
    return this.setup.signup();
  }

  /** The farm's profile: name, area, place, map pin, time zone. Any member. */
  @Get('profile')
  @ApiHeader(FARM_HEADER)
  @UseGuards(FarmAccessGuard)
  @MembersOnly()
  profile(@CurrentFarm() farm: FarmContext) {
    return this.setup.profile(farm.farmId);
  }

  /** Change the farm's profile (Owners). null clears a field. */
  @Patch('profile')
  @ApiHeader(FARM_HEADER)
  @UseGuards(FarmAccessGuard)
  @Can('setup:write')
  @MembersOnly()
  updateProfile(@CurrentFarm() farm: FarmContext, @Body() dto: UpdateFarmProfileDto) {
    return this.setup.updateProfile(farm.farmId, dto);
  }
}
