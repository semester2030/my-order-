import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getDatabaseConfig } from './config/database.config.js';
import paymentConfig from './config/payment.config.js';
import payoutConfig from './config/payout.config.js';
import { AppController } from './app.controller';

// Modules
import { EmailModule } from './modules/email/email.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { AddressesModule } from './modules/addresses/addresses.module';
import { VendorsModule } from './modules/vendors/vendors.module';
import { MenuModule } from './modules/menu/menu.module';
import { VideosModule } from './modules/videos/videos.module';
import { FeedModule } from './modules/feed/feed.module';
import { CartModule } from './modules/cart/cart.module';
import { OrdersModule } from './modules/orders/orders.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AdminModule } from './modules/admin/admin.module';
import { EventRequestsModule } from './modules/event-requests/event-requests.module';
import { PrivateEventsModule } from './modules/private-events/private-events.module';
import { ServiceExperienceModule } from './modules/service-experience/service-experience.module';
import { KitchenExperienceModule } from './modules/kitchen-experience/kitchen-experience.module';

@Module({
  controllers: [AppController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      load: [paymentConfig, payoutConfig],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) =>
        getDatabaseConfig(configService),
      inject: [ConfigService],
    }),
    // Core modules
    EmailModule,
    AuthModule,
    UsersModule,
    AddressesModule,
    VendorsModule,
    MenuModule,
    VideosModule,
    FeedModule,
    CartModule,
    OrdersModule,
    DeliveryModule,
    DriversModule,
    JobsModule,
    PaymentsModule,
    PayoutsModule,
    NotificationsModule,
    AdminModule,
    EventRequestsModule,
    PrivateEventsModule,
    ServiceExperienceModule,
    KitchenExperienceModule,
  ],
})
export class AppModule {}
