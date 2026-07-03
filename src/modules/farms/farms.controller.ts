import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { FarmsService } from './farms.service';

@ApiTags('farms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('farms')
export class FarmsController {
  constructor(private readonly farms: FarmsService) {}

  /** List the farms the current user belongs to (for the app's farm switcher). */
  @Get()
  async listMine(@CurrentUser() user: AuthUser) {
    const memberships = await this.farms.listMyFarms(user.id);
    return memberships.map((m) => ({
      id: m.farm.id,
      name: m.farm.name,
      slug: m.farm.slug,
      role: m.role,
    }));
  }
}
