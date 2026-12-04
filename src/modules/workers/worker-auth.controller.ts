import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { WorkersService } from './workers.service';
import { DeviceSetupDto, LinkGoogleDto, RenameSelfDto, WorkerLoginDto } from './dto/worker.dto';
import { JwtAuthGuard, type AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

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

  /**
   * Google sign-in for workers: send the Google (Supabase) token; get the
   * same worker login as a PIN login. 403 if the account isn't linked to
   * a worker (owners and managers use /auth/login-event and /farms).
   */
  @Post('google')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  google(@CurrentUser() user: AuthUser) {
    return this.workers.googleLogin(user);
  }

  /** "Link Google" after a PIN login: Google token in the header, the worker's token in the body. */
  @Post('link-google')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  linkGoogle(@CurrentUser() user: AuthUser, @Body() dto: LinkGoogleDto) {
    return this.workers.linkGoogle(user, dto.workerToken);
  }

  /**
   * Swap a worker's login for a fresh one (same farm, same permissions as
   * now), so a phone that is used stays signed in. The app calls this in
   * the background; a PIN change or a turned-off worker still ends it (401).
   */
  @Post('renew')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(FarmAccessGuard)
  renew(@CurrentFarm() farm: FarmContext) {
    return this.workers.renew(farm);
  }

  /** Who this token belongs to (workers and members alike). */
  @Get('me')
  @ApiBearerAuth()
  @UseGuards(FarmAccessGuard)
  me(@CurrentFarm() farm: FarmContext) {
    return farm;
  }

  /** A worker changes their own name: answers `{ id, name }`. 409 if another worker has it. */
  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(FarmAccessGuard)
  renameSelf(@CurrentFarm() farm: FarmContext, @Body() dto: RenameSelfDto) {
    return this.workers.renameSelf(farm, dto.name);
  }
}
