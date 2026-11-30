import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { WorkersService } from './workers.service';
import { DeviceSetupDto, WorkerLoginDto } from './dto/worker.dto';

/**
 * PIN login for workers — no email or Google account. A farm phone is set
 * up once with the farm's join code; then each worker taps their name and
 * types their PIN. Wrong PINs lock the worker out for a while.
 */
@ApiTags('worker-auth')
@Controller('worker-auth')
export class WorkerAuthController {
  constructor(private readonly workers: WorkersService) {}

  @Post('device')
  @HttpCode(200)
  deviceSetup(@Body() dto: DeviceSetupDto) {
    return this.workers.deviceSetup(dto.joinCode);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: WorkerLoginDto) {
    return this.workers.login(dto);
  }

  /** Who this token belongs to (workers and members alike). */
  @Get('me')
  @ApiBearerAuth()
  @UseGuards(FarmAccessGuard)
  me(@CurrentFarm() farm: FarmContext) {
    return farm;
  }
}
