import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';

@ApiTags('notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Get notifications' })
  async getNotifications(@Request() req: { user: User }) {
    return this.notificationsService.getNotifications(req.user.id);
  }

  @Post('device-token')
  @ApiOperation({ summary: 'Register device push token' })
  async registerDeviceToken(@Request() req: { user: User }, @Body() body: { token?: string }) {
    return this.notificationsService.registerDeviceToken(req.user.id, body?.token || '');
  }
}
