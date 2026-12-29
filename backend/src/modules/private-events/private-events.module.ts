import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventOffer } from './entities/event-offer.entity';
import { PrivateEventRequest } from './entities/private-event-request.entity';
import { PrivateEventBookingEvent } from './entities/private-event-booking-event.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { PrivateEventsService } from './private-events.service';
import { PrivateEventsController } from './private-events.controller';
import { Vendor } from '../vendors/entities/vendor.entity';
import { KitchenCircle } from '../kitchen-experience/entities/kitchen-circle.entity';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([EventOffer, PrivateEventRequest, PrivateEventBookingEvent, Vendor, MenuItem, KitchenCircle]),
    NotificationsModule,
  ],
  controllers: [PrivateEventsController],
  providers: [PrivateEventsService],
  exports: [PrivateEventsService],
})
export class PrivateEventsModule {}
