import { Body, Controller, Delete, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { LoginEventDto } from './dto/login-event.dto';

@ApiTags('auth')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Record that the current user just logged in. */
  @Post('login-event')
  @HttpCode(204)
  async loginEvent(
    @CurrentUser() user: AuthUser,
    @Body() dto: LoginEventDto,
  ): Promise<void> {
    await this.auth.recordLogin(user, dto.userAgent);
  }

  /** Who am I + my recent logins. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.getMe(user);
  }

  /**
   * Delete my account: memberships, invite, login history and Google
   * sign-in. Farm records I entered stay with the farm. 409 while I am a
   * farm's only Owner.
   */
  @Delete('me')
  @HttpCode(204)
  async deleteMe(@CurrentUser() user: AuthUser): Promise<void> {
    await this.auth.deleteAccount(user);
  }
}
