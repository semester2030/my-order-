import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KitchenExperienceService } from './kitchen-experience.service';
import { KitchenExperienceController } from './kitchen-experience.controller';
import { KitchenPageController } from './kitchen-page.controller';
import { KitchenDirectoryController } from './kitchen-directory.controller';
import { KitchenCircle } from './entities/kitchen-circle.entity';
import { KitchenLike } from './entities/kitchen-like.entity';
import { KitchenView } from './entities/kitchen-view.entity';
import { Vendor } from '../vendors/entities/vendor.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { VideoAsset } from '../menu/entities/video-asset.entity';
import { EventOffer } from '../private-events/entities/event-offer.entity';
import { VendorsModule } from '../vendors/vendors.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Vendor,
      MenuItem,
      VideoAsset,
      EventOffer,
      KitchenCircle,
      KitchenLike,
      KitchenView,
    ]),
    VendorsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [KitchenExperienceController, KitchenPageController, KitchenDirectoryController],
  providers: [KitchenExperienceService],
  exports: [KitchenExperienceService],
})
export class KitchenExperienceModule {}
