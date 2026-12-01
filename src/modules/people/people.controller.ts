import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Can } from '../../common/decorators/can.decorator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { IdParamPipe } from '../../common/utils/id-param.pipe';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { PeopleService } from './people.service';
import { InviteDto, SetAccessDto } from './dto/people.dto';

/** People who sign in with Google: invites, roles and Custom access. Needs team:read to see, team:write to change. */
@ApiTags('people')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Farm-Id', required: false, description: 'Farm this request is for (defaults to your primary farm).' })
@UseGuards(FarmAccessGuard)
@Can('team:write')
@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  /** Everyone with Google access, pending invites, and the permission list with role presets. */
  @Can('team:read')
  @Get()
  list(@CurrentFarm() farm: FarmContext) {
    return this.people.list(farm);
  }

  /** Invite a Google email with a role (or Custom access). */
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

  /** Change a person's role or Custom access (you can't drop your own team:write). */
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
