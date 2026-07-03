import { Controller, Get, Headers, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CropsService } from './crops.service';
import { FarmsService } from '../farms/farms.service';

@ApiTags('crops')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('crops')
export class CropsController {
  constructor(
    private readonly crops: CropsService,
    private readonly farms: FarmsService,
  ) {}

  /** List all active crops for the selected farm (X-Farm-Id, or primary). */
  @Get()
  @ApiHeader({
    name: 'X-Farm-Id',
    required: false,
    description: 'Farm this request is for. Defaults to your primary farm.',
  })
  async list(@CurrentUser() user: AuthUser, @Headers('x-farm-id') farmId?: string) {
    const membership = await this.farms.resolveFarmForUser(user.id, farmId);
    return this.crops.list(membership.farmId);
  }
}
