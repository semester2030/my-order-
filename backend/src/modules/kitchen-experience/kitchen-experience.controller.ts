import { vendorActor } from '../vendors/multi-category';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  Request,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { unlink } from 'fs/promises';
import { MAX_OFFER_PHOTOS } from './offer-photos';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { KitchenExperienceService } from './kitchen-experience.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApprovedVendorGuard } from '../vendors/guards/approved-vendor.guard';
import { User } from '../users/entities/user.entity';
import { JwtService } from '@nestjs/jwt';
import { storageConfig } from '../../config/storage.config';

@Controller('kitchen-experience')
export class KitchenExperienceController {
  constructor(
    private readonly service: KitchenExperienceService,
    private readonly jwt: JwtService,
  ) {}

  private optionalUserId(auth?: string): string | undefined {
    if (!auth?.startsWith('Bearer ')) return undefined;
    try {
      const payload = this.jwt.verify(auth.slice(7)) as { sub?: string; userId?: string };
      return payload.sub || payload.userId;
    } catch {
      return undefined;
    }
  }

  @Get('resolve/:vendorId')
  resolve(@Param('vendorId') vendorId: string) {
    return this.service.resolveEnabled(vendorId);
  }

  @Get('vendors/:vendorId')
  scene(
    @Param('vendorId') vendorId: string,
    @Headers('authorization') auth?: string,
  ) {
    return this.service.getPublicScene(vendorId, this.optionalUserId(auth));
  }

  @Get('kitchens/:slug')
  async bySlug(@Param('slug') slug: string) {
    const vendor = await this.service.findBySlug(slug);
    if (!vendor) return { enabled: false };
    return this.service.getPublicScene(vendor.id);
  }

  @Post('views')
  recordView(
    @Body()
    body: {
      eventId: string;
      vendorId: string;
      targetType: 'kitchen' | 'offer' | 'clip';
      targetId: string;
      playedMs: number;
      visible: boolean;
      preload?: boolean;
      background?: boolean;
    },
  ) {
    return this.service.recordView(body);
  }

  @Get('vendors/:vendorId/recommendation')
  recommend(
    @Param('vendorId') vendorId: string,
    @Query('itemIds') itemIds = '',
  ) {
    return this.service.recommend(
      vendorId,
      itemIds.split(',').map((id) => id.trim()).filter(Boolean),
    );
  }

  @Post('likes')
  @UseGuards(JwtAuthGuard)
  like(
    @Request() req: { user: User },
    @Body()
    body: {
      vendorId: string;
      targetType: 'kitchen' | 'offer' | 'clip';
      targetId: string;
    },
  ) {
    return this.service.toggleLike(
      req.user.id,
      body.vendorId,
      body.targetType,
      body.targetId,
    );
  }

  @Get('vendor/workspace')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  workspace(@Request() req: { user: User }) {
    return this.service.getVendorWorkspace(vendorActor(req));
  }

  @Post('vendor/offers')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  saveOffer(@Request() req: { user: User }, @Body() body: any) {
    return this.service.saveOffer(vendorActor(req), body);
  }

  @Post('vendor/offers/:id/availability')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  setAvailability(
    @Request() req: { user: User },
    @Param('id') id: string,
    @Body() body: { isAvailable?: boolean },
  ) {
    return this.service.setOfferAvailability(vendorActor(req), id, body?.isAvailable === true);
  }

  @Post('vendor/offers/:id/media')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'image', maxCount: 1 },
        { name: 'gallery', maxCount: MAX_OFFER_PHOTOS + 1 },
        { name: 'clip', maxCount: 1 },
      ],
      {
        ...storageConfig,
        fileFilter: (req, file, cb) => {
          const allowed = file.fieldname === 'clip'
            ? file.mimetype.startsWith('video/')
            : ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.mimetype);
          if (!allowed) return cb(new BadRequestException('نوع ملف الوسائط غير مدعوم'), false);
          return storageConfig.fileFilter(req, file, cb);
        },
      },
    ),
  )
  async attachMedia(
    @Request() req: { user: User },
    @Param('id') offerId: string,
    @Body() body: { photoOrder?: string; expectedPhotos?: string; clearClip?: string },
    @UploadedFiles()
    files: {
      image?: { filename: string; path: string }[];
      gallery?: { filename: string; path: string }[];
      clip?: { filename: string; path: string }[];
    },
  ) {
    try {
      return await this.service.attachOfferMedia(vendorActor(req), offerId, files || {}, body || {});
    } catch (error) {
      // Multer has already written the files; the database transaction did not publish them.
      const uploaded = [...(files?.image || []), ...(files?.gallery || []), ...(files?.clip || [])];
      await Promise.allSettled(uploaded.map((file) => unlink(file.path)));
      throw error;
    }
  }

  @Post('vendor/event-offers/:id/media')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'image', maxCount: 1 },
        { name: 'gallery', maxCount: MAX_OFFER_PHOTOS + 1 },
        { name: 'clip', maxCount: 1 },
      ],
      {
        ...storageConfig,
        fileFilter: (req, file, cb) => {
          const allowed = file.fieldname === 'clip'
            ? file.mimetype.startsWith('video/')
            : ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.mimetype);
          if (!allowed) return cb(new BadRequestException('نوع ملف الوسائط غير مدعوم'), false);
          return storageConfig.fileFilter(req, file, cb);
        },
      },
    ),
  )
  async attachEventOfferMedia(
    @Request() req: { user: User },
    @Param('id') offerId: string,
    @Body() body: { photoOrder?: string; expectedPhotos?: string; clearClip?: string },
    @UploadedFiles()
    files: {
      image?: { filename: string; path: string }[];
      gallery?: { filename: string; path: string }[];
      clip?: { filename: string; path: string }[];
    },
  ) {
    try {
      return await this.service.attachEventOfferMedia(vendorActor(req), offerId, files || {}, body || {});
    } catch (error) {
      const uploaded = [...(files?.image || []), ...(files?.gallery || []), ...(files?.clip || [])];
      await Promise.allSettled(uploaded.map((file) => unlink(file.path)));
      throw error;
    }
  }

  @Put('vendor/circles/order')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  reorder(@Request() req: { user: User }, @Body() body: { keys: string[] }) {
    return this.service.reorderCircles(vendorActor(req), body.keys || []);
  }

  @Put('vendor/circles/:key/published')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  setCirclePublished(
    @Request() req: { user: User },
    @Param('key') key: string,
    @Body() body: { published: boolean },
  ) {
    return this.service.setCirclePublished(vendorActor(req), key, body.published === true);
  }

  @Put('vendor/offers/order')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  reorderOffers(@Request() req: { user: User }, @Body() body: { ids: string[] }) {
    return this.service.reorderOffers(vendorActor(req), body.ids || []);
  }

  @Put('vendor/event-offers/order')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  reorderEventOffers(@Request() req: { user: User }, @Body() body: { ids: string[] }) {
    return this.service.reorderEventOffers(vendorActor(req), body.ids || []);
  }

  @Put('vendor/event-offers/:id/active')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  setEventOfferActive(
    @Request() req: { user: User },
    @Param('id') offerId: string,
    @Body() body: { isActive: boolean },
  ) {
    return this.service.setEventOfferActive(vendorActor(req), offerId, body.isActive === true);
  }
}
