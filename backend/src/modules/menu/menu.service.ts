import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MenuItem } from './entities/menu-item.entity';
import { VideoAsset } from './entities/video-asset.entity';
import { toPublicMenuItems } from './menu-item.presenter';
import { KitchenCircle } from '../kitchen-experience/entities/kitchen-circle.entity';

@Injectable()
export class MenuService {
  constructor(
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectRepository(VideoAsset)
    private readonly videoAssetRepository: Repository<VideoAsset>,
    @InjectRepository(KitchenCircle)
    private readonly circleRepository: Repository<KitchenCircle>,
  ) {}

  async getVendorMenu(vendorId: string) {
    const items = await this.menuItemRepository.find({
      where: { vendorId, isAvailable: true },
    });
    return toPublicMenuItems(await this.onlyPublishedCircles(vendorId, items));
  }

  async getSignatureItems(vendorId: string) {
    const items = await this.menuItemRepository.find({
      where: { vendorId, isSignature: true, isAvailable: true },
    });
    return toPublicMenuItems(await this.onlyPublishedCircles(vendorId, items));
  }

  /** الرابط المباشر يتبع نشر الدائرة. البرومو المستقل يبقى بقرار نشره. */
  private async onlyPublishedCircles(vendorId: string, items: MenuItem[]) {
    const circles = await this.circleRepository.find({ where: { vendorId } });
    if (!circles.length) return items;
    const keys = new Set(circles.filter((circle) => circle.published).map((circle) => circle.key));
    return items.filter((item) => item.profilePromo || !item.circleKey || keys.has(item.circleKey));
  }
}
