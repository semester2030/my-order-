import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';
import { MenuItem } from './entities/menu-item.entity';
import { VideoAsset } from './entities/video-asset.entity';
import { KitchenCircle } from '../kitchen-experience/entities/kitchen-circle.entity';

@Module({
  imports: [TypeOrmModule.forFeature([MenuItem, VideoAsset, KitchenCircle])],
  controllers: [MenuController],
  providers: [MenuService],
  exports: [MenuService, TypeOrmModule],
})
export class MenuModule {}
