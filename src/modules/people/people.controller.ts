import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can, MembersOnly } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { PeopleService } from './people.service';
import { InviteDto, SetAccessDto, SetWorkerRoleDto } from './dto/people.dto';
import { FARM_HEADER } from '../../common/http/farm-header';

/** People who sign in with Google: invites and roles. Owners only (setup:write). */
@ApiTags('people')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Can('setup:write')
@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  /** Everyone with Google access, pending invites, and what each role may do. */
  @Get()
  list(@CurrentFarm() farm: FarmContext) {
    return this.people.list(farm);
  }

  /** Invite a Google email with a role. */
  @Post('invites')
  invite(@CurrentFarm() farm: FarmContext, @Body() dto: InviteDto) {
    return this.people.invite(farm, dto);
  }

  @Patch('invites/:id')
  updateInvite(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: SetAccessDto) {
    return this.people.updateInvite(farm, id, dto);
  }

  @Delete('invites/:id')
  @HttpCode(204)
  removeInvite(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.people.removeInvite(farm, id);
  }

  /** Give a worker who signs in with Google a member role (they stop being a worker). */
  @Patch('workers/:workerId')
  setWorkerRole(
    @CurrentFarm() farm: FarmContext,
    @Param('workerId', ParseUUIDPipe) workerId: string,
    @Body() dto: SetWorkerRoleDto,
  ) {
    return this.people.setWorkerRole(farm, workerId, dto);
  }

  /**
   * Owner's "View as" this person (e.g. one Manager): a read-only, one-hour
   * login as them on this farm, so the Owner sees exactly their screens and
   * tasks. Every change made with it is refused (403 PREVIEW_ONLY).
   */
  @MembersOnly()
  @Post(':id/preview')
  @HttpCode(200)
  preview(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.people.preview(farm, id);
  }

  /** Change a person's role (you can't stop being an Owner yourself); 'worker' moves them to a worker. */
  @Patch(':id')
  updateMember(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string, @Body() dto: SetAccessDto) {
    return this.people.updateMember(farm, id, dto);
  }

  /** Remove a person's access to this farm (not your own). Their entries stay. */
  @Delete(':id')
  @HttpCode(204)
  removeMember(@CurrentFarm() farm: FarmContext, @Param('id', IdParamPipe) id: string) {
    return this.people.removeMember(farm, id);
  }
}
