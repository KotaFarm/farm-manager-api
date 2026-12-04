import { Body, Controller, Delete, Param, Put, UseGuards, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, type AuthUser } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { NotificationsService } from './notifications.service';
import { PushDeviceDto } from './dto/push-device.dto';

/**
 * The signed-in member's phones for push notifications (new harvests and
 * sales). Not farm-scoped: a phone belongs to a person; who is told about
 * a farm's entries is decided by their role on that farm.
 */
@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('push-devices')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Register this phone, or switch its harvest / sale notifications on or off. */
  @Put()
  save(@CurrentUser() user: AuthUser, @Body() dto: PushDeviceDto) {
    return this.notifications.saveDevice(user.id, dto);
  }

  /** Stop notifications to this phone (sign-out). */
  @Delete(':token')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    return this.notifications.removeDevice(user.id, token);
  }
}
