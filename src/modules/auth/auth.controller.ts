import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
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
}
