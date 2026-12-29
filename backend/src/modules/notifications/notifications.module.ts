import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { FcmModule } from './fcm/fcm.module';
import { DriverNotificationsService } from './driver/driver-notifications.service';
import { Driver } from '../drivers/entities/driver.entity';
import { PrivateEventRequest } from '../private-events/entities/private-event-request.entity';
import { VendorStaff } from '../vendors/entities/vendor-staff.entity';
import { User } from '../users/entities/user.entity';
import { InboxNotification } from './entities/inbox-notification.entity';

@Module({
  imports: [FcmModule, TypeOrmModule.forFeature([Driver, PrivateEventRequest, VendorStaff, User, InboxNotification])],
  controllers: [NotificationsController],
  providers: [NotificationsService, DriverNotificationsService],
  exports: [NotificationsService, DriverNotificationsService],
})
export class NotificationsModule {}
