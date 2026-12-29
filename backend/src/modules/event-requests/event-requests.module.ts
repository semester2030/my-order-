import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventRequestsController } from './event-requests.controller';
import { EventRequestsService } from './event-requests.service';
import { EventRequest } from './entities/event-request.entity';
import { Vendor } from '../vendors/entities/vendor.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { PaymentsModule } from '../payments/payments.module';
import { PayoutsModule } from '../payouts/payouts.module';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([EventRequest, Vendor, MenuItem]),
    PaymentsModule,
    PayoutsModule,
  ],
  controllers: [EventRequestsController],
  providers: [EventRequestsService],
  exports: [EventRequestsService],
})
export class EventRequestsModule {}
