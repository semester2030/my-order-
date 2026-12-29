import { vendorActor } from './multi-category';
import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  Request,
  HttpCode,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { storageConfig } from '../../config/storage.config';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiConsumes,
} from '@nestjs/swagger';
import { VendorsService } from './vendors.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApprovedVendorGuard } from './guards/approved-vendor.guard';
import { VendorOperationalComplianceGuard } from './guards/vendor-operational-compliance.guard';
import { RegisterVendorDto } from './dto/register-vendor.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { AddCertificateDto } from './dto/add-certificate.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { RejectOrderDto } from './dto/reject-order.dto';
import { AddStaffDto } from './dto/add-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { User } from '../users/entities/user.entity';
import { toPublicVendor } from './public-vendor.presenter';
import { OrderStatus } from '../orders/entities/order.entity';
import { PrivateEventsService } from '../private-events/private-events.service';
import { EventRequestsService } from '../event-requests/event-requests.service';
import { CreateEventOfferDto } from '../private-events/dto/create-event-offer.dto';
import { AcceptMenuOfferingTermsDto } from './dto/accept-menu-offering-terms.dto';
import { QuoteHomeCookingDto } from '../event-requests/dto/quote-home-cooking.dto';
import { HandoverHomeCookingDto } from '../event-requests/dto/handover-home-cooking.dto';

@ApiTags('vendors')
@Controller('vendors')
export class VendorsController {
  constructor(
    private readonly vendorsService: VendorsService,
    private readonly privateEventsService: PrivateEventsService,
    private readonly eventRequestsService: EventRequestsService,
  ) {}

  /** طبخ ذبائح / شواء فقط — يُستخدم لمسارات حجز الطبّاخ */
  private async resolveChefBookingVendorId(req: {
    user: User;
  }): Promise<string> {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found');
    }
    const vendor = await this.vendorsService.getVendor(vendorId);
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    const cat = vendor.providerCategory ?? '';
    if (cat !== 'popular_cooking' && cat !== 'grilling') {
      throw new ForbiddenException(
        'طلبات حجز الطبّاخ (ذبائح/شواء) متاحة لمقدّمي طبخ الذبائح والشواء فقط',
      );
    }
    return vendorId;
  }

  /** طبخ منزلي فقط */
  private async resolveHomeCookingVendorId(req: { user: User }): Promise<string> {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found');
    }
    const vendor = await this.vendorsService.getVendor(vendorId);
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    const cat = vendor.providerCategory ?? '';
    if (cat !== 'home_cooking') {
      throw new ForbiddenException('طلبات الطبخ المنزلي متاحة لمقدّمي الطبخ المنزلي فقط');
    }
    return vendorId;
  }

  @Post('register')
  @ApiOperation({
    summary: 'تسجيل مقدّم خدمة (طبّاخ منزلي، شعبي، شواء، مناسبات/بوفيه)',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'commercialRegistration', maxCount: 1 },
        { name: 'ownerId', maxCount: 1 },
        { name: 'logo', maxCount: 1 },
        { name: 'cover', maxCount: 1 },
        { name: 'restaurantImages', maxCount: 10 },
      ],
      storageConfig,
    ),
  )
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterVendorDto,
    @UploadedFiles()
    files?: {
      commercialRegistration?: any[];
      ownerId?: any[];
      logo?: any[];
      cover?: any[];
      restaurantImages?: any[];
    },
  ) {
    return this.vendorsService.register(dto, files);
  }

  @Get('registration-status/:id')
  @ApiOperation({ summary: 'Check registration status' })
  async getRegistrationStatus(@Param('id') id: string) {
    return this.vendorsService.getRegistrationStatus(id);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Get vendor profile (أي حالة تسجيل — للعرض في التطبيق قبل/بعد الاعتماد)',
  })
  async getProfile(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getProfile(vendorId);
  }

  @Put('profile')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update vendor profile' })
  async updateProfile(
    @Request() req: { user: User },
    @Body() dto: UpdateVendorProfileDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.updateProfile(vendorId, dto);
  }

  @Patch('change-password')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change vendor password' })
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Request() req: { user: User },
    @Body() dto: ChangePasswordDto,
  ) {
    return this.vendorsService.changePassword(
      req.user.id,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Post('certificates')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add certificate' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileFieldsInterceptor(
      [{ name: 'certificateImage', maxCount: 1 }],
      storageConfig,
    ),
  )
  async addCertificate(
    @Request() req: { user: User },
    @Body() dto: AddCertificateDto,
    @UploadedFiles()
    files?: {
      certificateImage?: any[];
    },
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.addCertificate(
      vendorId,
      dto,
      files?.certificateImage?.[0],
    );
  }

  @Get('certificates')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor certificates' })
  async getCertificates(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getCertificates(vendorId);
  }

  // Vendor Orders Management
  @Get('orders')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor orders' })
  async getOrders(
    @Request() req: { user: User },
    @Query('status') status?: OrderStatus,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getVendorOrders(vendorId, status);
  }

  @Get('orders/:orderId')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor order details' })
  async getOrder(
    @Request() req: { user: User },
    @Param('orderId') orderId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getVendorOrder(vendorId, orderId);
  }

  @Post('orders/:orderId/accept')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Accept order' })
  @HttpCode(HttpStatus.OK)
  async acceptOrder(
    @Request() req: { user: User },
    @Param('orderId') orderId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.acceptOrder(vendorId, orderId);
  }

  @Post('orders/:orderId/reject')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reject order' })
  @HttpCode(HttpStatus.OK)
  async rejectOrder(
    @Request() req: { user: User },
    @Param('orderId') orderId: string,
    @Body() dto: RejectOrderDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.rejectOrder(vendorId, orderId, dto.reason);
  }

  @Patch('orders/:orderId/status')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update order status' })
  async updateOrderStatus(
    @Request() req: { user: User },
    @Param('orderId') orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.updateOrderStatus(vendorId, orderId, dto.status);
  }

  // Vendor Menu Management
  @Get('menu-offering-terms/status')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'حالة قبول الشروط العامة لعرض الوجبات (قبل أول إضافة وجبة — مشتركة لكل الفئات)',
  })
  async getMenuOfferingTermsStatus(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getMenuOfferingTermsStatus(vendorId);
  }

  @Post('menu-offering-terms/accept')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'قبول الشروط العامة لعرض الوجبات' })
  @HttpCode(HttpStatus.OK)
  async acceptMenuOfferingTerms(
    @Request() req: { user: User },
    @Body() dto: AcceptMenuOfferingTermsDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    await this.vendorsService.acceptMenuOfferingTerms(
      vendorId,
      dto.documentVersion,
    );
    return { success: true };
  }

  @Get('menu')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor menu' })
  async getMenu(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getVendorMenu(vendorId);
  }

  @Post('menu')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add menu item' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'image', maxCount: 1 }], storageConfig),
  )
  @HttpCode(HttpStatus.CREATED)
  async addMenuItem(
    @Request() req: { user: User },
    @Body()
    body: {
      name: string;
      description?: string;
      price?: string;
      isSignature?: string;
      isAvailable?: string;
      /** رابط صورة جاهز (مثلاً Cloudflare) عندما لا يُرفع ملف */
      imageUrl?: string;
      /** إعلان تعريفي للمطبخ المنزلي — الصورة غير إلزامية */
      profilePromo?: string;
    },
    @UploadedFiles() files?: { image?: any[] },
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    const rawPrice = body.price?.trim();
    const parsedPrice =
      rawPrice === undefined || rawPrice === ''
        ? undefined
        : Number.parseFloat(rawPrice);
    const fileName = files?.image?.[0]?.filename;
    const urlImage = body.imageUrl?.trim();
    return this.vendorsService.addMenuItem(vendorId, {
      name: body.name,
      description: body.description,
      price:
        parsedPrice === undefined || Number.isNaN(parsedPrice)
          ? undefined
          : parsedPrice,
      image: fileName || urlImage || undefined,
      isSignature: body.isSignature === 'true',
      isAvailable: body.isAvailable !== 'false',
      profilePromo: body.profilePromo === 'true',
    });
  }

  @Put('menu/:id')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update menu item' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'image', maxCount: 1 }], storageConfig),
  )
  async updateMenuItem(
    @Request() req: { user: User },
    @Param('id') menuItemId: string,
    @Body()
    body: {
      name?: string;
      description?: string;
      price?: string;
      isSignature?: string;
      isAvailable?: string;
      imageUrl?: string;
    },
    @UploadedFiles() files?: { image?: any[] },
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    const rawUpPrice = body.price?.trim();
    const parsedUpPrice =
      rawUpPrice === undefined
        ? undefined
        : rawUpPrice === ''
          ? null
          : Number.parseFloat(rawUpPrice);
    const upFile = files?.image?.[0]?.filename;
    const upUrl = body.imageUrl?.trim();
    const patch: {
      name?: string;
      description?: string;
      price?: number | null;
      image?: string;
      isSignature?: boolean;
      isAvailable?: boolean;
    } = {
      name: body.name,
      description: body.description,
      price:
        parsedUpPrice === undefined
          ? undefined
          : Number.isNaN(parsedUpPrice)
            ? undefined
            : parsedUpPrice,
      isSignature:
        body.isSignature !== undefined
          ? body.isSignature === 'true'
          : undefined,
      isAvailable:
        body.isAvailable !== undefined
          ? body.isAvailable !== 'false'
          : undefined,
    };
    if (upFile) {
      patch.image = upFile;
    } else if (body.imageUrl !== undefined) {
      patch.image = upUrl || undefined;
    }
    return this.vendorsService.updateMenuItem(vendorId, menuItemId, patch);
  }

  @Delete('menu/:id')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete menu item' })
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMenuItem(
    @Request() req: { user: User },
    @Param('id') menuItemId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    await this.vendorsService.deleteMenuItem(vendorId, menuItemId);
  }

  @Patch('menu/:id/availability')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Set menu item availability' })
  async toggleMenuItemAvailability(
    @Request() req: { user: User },
    @Param('id') menuItemId: string,
    @Body() body: { isAvailable?: boolean },
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.setMenuItemAvailability(
      vendorId,
      menuItemId,
      body.isAvailable,
    );
  }

  // Vendor Analytics
  @Get('analytics')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor analytics' })
  async getAnalytics(
    @Request() req: { user: User },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getVendorAnalytics(
      vendorId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  // Vendor Staff Management
  @Get('staff')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get vendor staff' })
  async getStaff(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.getVendorStaff(vendorId);
  }

  @Post('staff')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add staff member' })
  @HttpCode(HttpStatus.CREATED)
  async addStaff(@Request() req: { user: User }, @Body() dto: AddStaffDto) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.addStaff(vendorId, dto);
  }

  @Put('staff/:id')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update staff member' })
  async updateStaff(
    @Request() req: { user: User },
    @Param('id') staffId: string,
    @Body() dto: UpdateStaffDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    return this.vendorsService.updateStaff(vendorId, staffId, dto);
  }

  @Delete('staff/:id')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove staff member' })
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeStaff(
    @Request() req: { user: User },
    @Param('id') staffId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) {
      throw new NotFoundException('Vendor not found for this user');
    }
    await this.vendorsService.removeStaff(vendorId, staffId);
  }

  // المناسبات والحفلات — عروض المقدم
  @Get('event-offers')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'عروض المناسبات والحفلات (للمقدم)' })
  async getMyEventOffers(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.getVendorEventOffersForManagement(
      vendorId,
    );
  }

  @Post('event-offers')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'إضافة عرض مناسبة' })
  @HttpCode(HttpStatus.CREATED)
  async createEventOffer(
    @Request() req: { user: User },
    @Body() dto: CreateEventOfferDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.createEventOffer(vendorId, dto);
  }

  @Put('event-offers/:offerId')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'تحديث عرض مناسبة' })
  async updateEventOffer(
    @Request() req: { user: User },
    @Param('offerId') offerId: string,
    @Body() dto: CreateEventOfferDto,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.updateEventOffer(vendorId, offerId, dto);
  }

  @Delete('event-offers/:offerId')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'حذف عرض مناسبة' })
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteEventOffer(
    @Request() req: { user: User },
    @Param('offerId') offerId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    await this.privateEventsService.deleteEventOffer(vendorId, offerId);
  }

  @Get('private-event-requests')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'طلبات المناسبات الواردة للمقدم' })
  async getPrivateEventRequests(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.findPrivateEventRequestsByVendor(vendorId);
  }

  @Get('private-event-requests/:requestId')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async getPrivateEventRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.findPrivateEventRequestForVendor(vendorId, requestId);
  }

  @Post('private-event-requests/:requestId/accept')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'قبول طلب مناسبة' })
  @HttpCode(HttpStatus.OK)
  async acceptPrivateEventRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.updatePrivateEventRequestStatus(
      vendorId,
      requestId,
      'accepted',
    );
  }

  @Post('private-event-requests/:requestId/reject')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'رفض طلب مناسبة' })
  @HttpCode(HttpStatus.OK)
  async rejectPrivateEventRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.updatePrivateEventRequestStatus(
      vendorId,
      requestId,
      'rejected',
    );
  }

  @Post('private-event-requests/:requestId/quote')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async quotePrivateEventRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
    @Body() body: { amount: number },
  ) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.quotePrivateEventRequest(vendorId, requestId, Number(body.amount));
  }

  @Post('private-event-requests/:requestId/ready')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async readyPrivateEventRequest(@Request() req: { user: User }, @Param('requestId') requestId: string) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.vendorAdvance(vendorId, requestId, 'ready');
  }

  @Post('private-event-requests/:requestId/handover')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async handoverPrivateEventRequest(@Request() req: { user: User }, @Param('requestId') requestId: string) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.vendorAdvance(vendorId, requestId, 'handed_over');
  }

  @Get('event-buffet')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async getEventBuffet(@Request() req: { user: User }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    const vendor = await this.vendorsService.getProfile(vendorId);
    return this.privateEventsService.buffetStatus(vendor);
  }

  @Put('event-buffet')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async setEventBuffet(@Request() req: { user: User }, @Body() body: { offersEventBuffet: boolean }) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(vendorActor(req));
    if (!vendorId) throw new NotFoundException('Vendor not found');
    return this.privateEventsService.setCookBuffetChoice(vendorId, body.offersEventBuffet === true);
  }

  // ——— حجز الطبّاخ (طبخ ذبائح + شواء خارجي) — قبول / رفض + قائمة ———
  @Get('chef-booking-requests')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'طلبات حجز الطبّاخ الواردة (طبخ ذبائح / شواء) — مع إلغاء تلقائي عند انتهاء المهلة',
  })
  async getChefBookingRequests(@Request() req: { user: User }) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.findChefBookingsForVendor(vendorId);
  }

  @Post('chef-booking-requests/:requestId/accept')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'قبول طلب حجز طبّاخ (ذبائح/شواء)' })
  @HttpCode(HttpStatus.OK)
  async acceptChefBookingRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.acceptChefBookingByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('chef-booking-requests/:requestId/reject')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'اعتذار / رفض طلب حجز طبّاخ (ذبائح/شواء)' })
  @HttpCode(HttpStatus.OK)
  async rejectChefBookingRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.rejectChefBookingByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('chef-booking-requests/:requestId/quote')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'عرض سعر لحجز ذبائح/شواء (قيد الانتظار) — نفس مسار الطبخ المنزلي',
  })
  @HttpCode(HttpStatus.OK)
  async quoteChefBookingRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
    @Body() dto: QuoteHomeCookingDto,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.quoteHomeCookingByVendor(
      vendorId,
      requestId,
      dto,
    );
  }

  @Post('chef-booking-requests/:requestId/accept-cash')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'قبول الدفع نقداً لحجز ذبائح/شواء' })
  @HttpCode(HttpStatus.OK)
  async acceptChefBookingCash(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.acceptCashOrderByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('chef-booking-requests/:requestId/confirm-payment-received')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'تأكيد استلام الدفع لحجز ذبائح/شواء' })
  @HttpCode(HttpStatus.OK)
  async confirmChefBookingPaymentReceived(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.confirmServicePaymentByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('chef-booking-requests/:requestId/mark-ready')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'تمييز حجز ذبائح/شواء كجاهز بعد تأكيد الدفع' })
  @HttpCode(HttpStatus.OK)
  async markChefBookingReady(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.markHomeCookingReadyByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('chef-booking-requests/:requestId/mark-handed-over')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'تأكيد تسليم حجز ذبائح/شواء للعميل — بعد حالة جاهز',
  })
  @HttpCode(HttpStatus.OK)
  async markChefBookingHandedOver(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
    @Body() dto?: HandoverHomeCookingDto,
  ) {
    const vendorId = await this.resolveChefBookingVendorId(req);
    return this.eventRequestsService.markHomeCookingHandedOverByVendor(
      vendorId,
      requestId,
      dto,
    );
  }

  // ——— الطبخ المنزلي — عرض سعر / رفض / جاهز ———
  @Get('home-cooking-requests')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'طلبات الطبخ المنزلي الواردة للمطبخ' })
  async getHomeCookingRequests(@Request() req: { user: User }) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.findHomeCookingRequestsForVendor(vendorId);
  }

  @Post('home-cooking-requests/:requestId/quote')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'عرض سعر لطلب طبخ منزلي (قيد الانتظار)' })
  @HttpCode(HttpStatus.OK)
  async quoteHomeCookingRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
    @Body() dto: QuoteHomeCookingDto,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.quoteHomeCookingByVendor(
      vendorId,
      requestId,
      dto,
    );
  }

  @Post('home-cooking-requests/:requestId/reject')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'رفض طلب طبخ منزلي' })
  @HttpCode(HttpStatus.OK)
  async rejectHomeCookingRequest(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.rejectHomeCookingByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('home-cooking-requests/:requestId/accept-cash')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'قبول الدفع نقداً — بدء التنفيذ دون انتظار استلام المبلغ' })
  @HttpCode(HttpStatus.OK)
  async acceptHomeCookingCash(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.acceptCashOrderByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('home-cooking-requests/:requestId/confirm-payment-received')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'تأكيد استلام الدفع (STC أو كاش) — بدء التنفيذ' })
  @HttpCode(HttpStatus.OK)
  async confirmHomeCookingPaymentReceived(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.confirmServicePaymentByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('home-cooking-requests/:requestId/mark-ready')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({ summary: 'تمييز طلب طبخ منزلي كجاهز للاستلام' })
  @HttpCode(HttpStatus.OK)
  async markHomeCookingReady(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.markHomeCookingReadyByVendor(
      vendorId,
      requestId,
    );
  }

  @Post('home-cooking-requests/:requestId/mark-handed-over')
  @UseGuards(
    JwtAuthGuard,
    ApprovedVendorGuard,
    VendorOperationalComplianceGuard,
  )
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'تأكيد تسليم طلب الطبخ المنزلي (للعميل أو لمندوب) — بعد حالة جاهز',
  })
  @HttpCode(HttpStatus.OK)
  async markHomeCookingHandedOver(
    @Request() req: { user: User },
    @Param('requestId') requestId: string,
    @Body() dto?: HandoverHomeCookingDto,
  ) {
    const vendorId = await this.resolveHomeCookingVendorId(req);
    return this.eventRequestsService.markHomeCookingHandedOverByVendor(
      vendorId,
      requestId,
      dto,
    );
  }

  @Get('multi-category')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  getMultiCategory(@Request() req: { user: User }) {
    return this.vendorsService.multiCategoryAccess(req.user.id);
  }

  @Get('multi-category/inbox')
  @UseGuards(JwtAuthGuard, ApprovedVendorGuard)
  @ApiBearerAuth()
  async getMultiCategoryInbox(@Request() req: { user: User }) {
    const kitchens = await this.vendorsService.requireMultiCategoryKitchens(req.user.id);
    const items: Record<string, unknown>[] = [];
    const money = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
    for (const { vendorId, category } of kitchens) {
      const base = { category, vendorId };
      for (const o of (await this.vendorsService.getVendorOrders(vendorId)) as any[]) {
        items.push({ ...base, id: o.id, kind: 'order', reference: o.orderNumber ?? null, title: (o.items || []).map((i: any) => i.menuItem?.name).filter(Boolean).join('، ') || null, status: o.status, amount: money(o.total), customerName: o.user?.name ?? null, createdAt: o.createdAt });
      }
      const bookings: any[] = category === 'home_cooking'
        ? await this.eventRequestsService.findHomeCookingRequestsForVendor(vendorId)
        : category === 'private_events' ? [] : await this.eventRequestsService.findChefBookingsForVendor(vendorId);
      for (const b of bookings) {
        items.push({ ...base, id: b.id, kind: category === 'home_cooking' ? 'home_cooking' : 'chef_booking', reference: null, title: b.offerTitle || b.customDishNames || null, status: b.status, amount: money(b.quotedAmount), customerName: b.user?.name ?? null, createdAt: b.createdAt });
      }
      for (const e of (await this.privateEventsService.findPrivateEventRequestsByVendor(vendorId)) as any[]) {
        items.push({ ...base, id: e.id, kind: 'event', reference: null, title: e.offerTitle || null, status: e.status, amount: money(e.quotedAmount), customerName: e.user?.name ?? null, createdAt: e.createdAt });
      }
    }
    items.sort((a, b) => new Date(b.createdAt as any).getTime() - new Date(a.createdAt as any).getTime());
    return { items };
  }

  @Get(':id/event-offers')
  @ApiOperation({ summary: 'عروض المناسبات للمقدم (عام)' })
  async getVendorEventOffers(@Param('id') id: string) {
    return this.privateEventsService.getPublicVendorEventOffers(id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get vendor details' })
  async getVendor(@Param('id') id: string) {
    const vendor = await this.vendorsService.getPublicVendor(id);
    if (!vendor) throw new NotFoundException('Vendor not found');
    return toPublicVendor(vendor);
  }
}
