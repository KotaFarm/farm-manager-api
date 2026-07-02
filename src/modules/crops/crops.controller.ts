import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CropsService } from './crops.service';
import { FarmsService } from '../farms/farms.service';

@ApiTags('crops')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('crops')
export class CropsController {
  constructor(
    private readonly crops: CropsService,
    private readonly farms: FarmsService,
  ) {}

  /** List all active crops for the current user's farm. */
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const membership = await this.farms.getPrimaryFarm(user.id);
    if (!membership) throw new ForbiddenException('User has no farm membership');
    return this.crops.list(membership.farmId);
  }
}
