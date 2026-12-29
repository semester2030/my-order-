import {
  Controller,
  Get,
  Post,
  Patch,
  Query,
  Param,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdminService } from './admin.service';
import { AuditService } from './audit.service';
import { AdminJwtGuard } from './guards/admin-jwt.guard';
import { RolesGuard } from './guards/roles.guard';
import { Roles } from './decorators/roles.decorator';
import { AdminTokenPayload } from './admin-auth.service';
import { VendorStatus } from '../vendors/enums/vendor-status.enum';
import { DriverStatus } from '../drivers/enums/driver-status.enum';
import { OrderStatus } from '../orders/entities/order.entity';
import { RejectReasonDto } from './dto/reject-reason.dto';
import { ForceOrderStatusDto } from './dto/force-order-status.dto';
import { EventRequestsService } from '../event-requests/event-requests.service';
import { presentEventRequests } from '../event-requests/event-request.presenter';
import { ServiceExperienceService } from '../service-experience/service-experience.service';
import { PaymentsService } from '../payments/payments.service';
import { AdminUpdateQualityTicketDto } from '../service-experience/dto/admin-update-quality-ticket.dto';
import { QualityTicketStatus } from '../service-experience/service-experience.constants';

@ApiTags('admin')
@Controller('admin')
@UseGuards(AdminJwtGuard, RolesGuard)
@ApiBearerAuth('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly auditService: AuditService,
    private readonly eventRequestsService: EventRequestsService,
    private readonly serviceExperienceService: ServiceExperienceService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Get admin dashboard' })
  async getDashboard() {
    return this.adminService.getDashboard();
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Get audit logs (with actor name/email)' })
  async getAuditLogs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('actorId') actorId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.auditService.findMany({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      action,
      entityType,
      actorId,
      dateFrom,
      dateTo,
    });
  }

  @Get('vendors')
  @ApiOperation({ summary: 'List vendors' })
  async getVendors(
    @Query('status') status?: VendorStatus,
    @Query('registrationQueue') registrationQueue?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const rq = registrationQueue?.toLowerCase();
    return this.adminService.getVendorsList({
      registrationQueue: rq === '1' || rq === 'true' || rq === 'yes',
      status,
      category,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('vendors/:id')
  @ApiOperation({ summary: 'Get vendor by id' })
  async getVendorById(@Param('id') id: string) {
    return this.adminService.getVendorById(id);
  }

  @Get('drivers')
  @ApiOperation({ summary: 'List drivers' })
  async getDrivers(
    @Query('status') status?: DriverStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getDriversList({
      status,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('drivers/:id')
  @ApiOperation({ summary: 'Get driver by id' })
  async getDriverById(@Param('id') id: string) {
    return this.adminService.getDriverById(id);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List orders' })
  async getOrders(
    @Query('status') status?: OrderStatus,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getOrdersList({
      status,
      dateFrom,
      dateTo,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Get order by id' })
  async getOrderById(@Param('id') id: string) {
    return this.adminService.getOrderById(id);
  }

  @Get('payments')
  @ApiOperation({ summary: 'List payments' })
  async getPayments(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getPaymentsList({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Post('payments/:paymentId/simulate-complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'إكمال دفع معلّق تجريبياً (غير الإنتاج) — نفس أثر webhook بعد التحقق',
  })
  async adminSimulatePaymentComplete(@Param('paymentId') paymentId: string) {
    return this.paymentsService.adminSimulateCompletePayment(paymentId);
  }

  @Get('payout-requests')
  @ApiOperation({ summary: 'قائمة طلبات تحويل مستحقات مقدّمي الخدمة' })
  async getPayoutRequests(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getPayoutRequestsList({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('home-cooking-live')
  @ApiOperation({
    summary:
      'طبخ منزلي نشط (مقبول / جاهز / مُسلَّم) — ليس من جدول orders',
  })
  async getHomeCookingLive(@Query('limit') limit?: string) {
    return this.adminService.getHomeCookingLiveList({
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('private-event-requests')
  async listPrivateEventRequests(
    @Query('q') q?: string,
    @Query('vendorId') vendorId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.listPrivateEventRequests({
      q,
      vendorId,
      status,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('event-requests/:id')
  async getEventRequest(@Param('id') id: string) {
    return this.adminService.getEventRequestDetail(id);
  }

  @Get('private-event-requests/:id')
  async getPrivateEventRequest(@Param('id') id: string) {
    return this.adminService.getPrivateEventRequestDetail(id);
  }

  @Post('private-event-requests/:id/verify-payment')
  @Roles('super_admin', 'ops', 'finance')
  async verifyPrivateEventPayment(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.verifyPrivateEventPayment(id, req.user.sub, req as any);
  }

  @Post('vendors/:id/event-buffet/suspend')
  @Roles('super_admin', 'ops')
  async suspendEventBuffet(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.setEventBuffetSuspension(id, true, body.reason, req.user.sub, req as any);
  }

  @Post('vendors/:id/event-buffet/unsuspend')
  @Roles('super_admin', 'ops')
  async unsuspendEventBuffet(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.setEventBuffetSuspension(id, false, body.reason, req.user.sub, req as any);
  }

  @Get('disputes')
  @ApiOperation({
    summary:
      'List disputes (stub — returns empty until disputes entity exists)',
  })
  async getDisputes(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getDisputesList({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('multi-category')
  @Roles('super_admin')
  listMultiCategory(@Query('email') email?: string) {
    return this.adminService.listMultiCategory(email);
  }

  @Post('multi-category/:userId/grant')
  @Roles('super_admin')
  grantMultiCategory(@Param('userId', ParseUUIDPipe) userId: string, @Body() body: { displayName?: string; reason?: string }, @Request() req: { user: AdminTokenPayload }) {
    return this.adminService.changeMultiCategory('grant', userId, body, req.user.sub, req as any);
  }

  @Post('multi-category/:userId/designate')
  @Roles('super_admin')
  designateMultiCategory(@Param('userId', ParseUUIDPipe) userId: string, @Body() body: { displayName?: string; reason?: string }, @Request() req: { user: AdminTokenPayload }) {
    return this.adminService.changeMultiCategory('designate', userId, body, req.user.sub, req as any);
  }

  @Post('multi-category/:userId/revoke')
  @Roles('super_admin')
  revokeMultiCategory(@Param('userId', ParseUUIDPipe) userId: string, @Body() body: { reason?: string }, @Request() req: { user: AdminTokenPayload }) {
    return this.adminService.changeMultiCategory('revoke', userId, body, req.user.sub, req as any);
  }

  @Post('vendors/:id/approve')
  @ApiOperation({ summary: 'Approve vendor' })
  async approveVendor(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.approveVendor(id, req.user.sub, req as any);
  }

  @Post('vendors/:id/reject')
  @ApiOperation({ summary: 'Reject vendor' })
  async rejectVendor(
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.rejectVendor(
      id,
      dto.reason ?? '',
      req.user.sub,
      req as any,
    );
  }

  @Post('vendors/:id/resend-registration-email')
  @ApiOperation({
    summary:
      'إعادة إرسال بريد «تم استلام طلب التسجيل» (pending_approval / under_review)',
  })
  async resendVendorRegistrationEmail(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.resendVendorRegistrationEmail(
      id,
      req.user.sub,
      req as any,
    );
  }

  @Post('vendors/:id/suspend')
  @ApiOperation({ summary: 'Suspend vendor' })
  async suspendVendor(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.suspendVendor(id, req.user.sub, req as any);
  }

  @Post('vendors/:id/reactivate')
  @ApiOperation({ summary: 'Reactivate suspended vendor' })
  async reactivateVendor(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.reactivateVendor(id, req.user.sub, req as any);
  }

  @Post('vendors/:id/remove-for-reregistration')
  @ApiOperation({
    summary:
      'Remove vendor and staff users (no orders) to free email for re-registration',
  })
  async removeVendorForReregistration(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.removeVendorForReregistration(
      id,
      req.user.sub,
      req as any,
    );
  }

  @Post('drivers/:id/approve')
  @ApiOperation({ summary: 'Approve driver' })
  async approveDriver(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.approveDriver(id, req.user.sub, req as any);
  }

  @Post('drivers/:id/reject')
  @ApiOperation({ summary: 'Reject driver' })
  async rejectDriver(
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.rejectDriver(
      id,
      dto.reason ?? '',
      req.user.sub,
      req as any,
    );
  }

  @Post('drivers/:id/suspend')
  @ApiOperation({ summary: 'Suspend driver' })
  async suspendDriver(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.suspendDriver(id, req.user.sub, req as any);
  }

  @Post('orders/:id/force-status')
  @ApiOperation({ summary: 'Force order status (admin)' })
  async forceOrderStatus(
    @Param('id') id: string,
    @Body() dto: ForceOrderStatusDto,
    @Request() req: { user: AdminTokenPayload },
  ) {
    return this.adminService.forceOrderStatus(
      id,
      dto.status,
      req.user.sub,
      req as any,
    );
  }

  @Get('risk-flags')
  @ApiOperation({ summary: 'Get risk flags' })
  async getRiskFlags() {
    return this.adminService.getRiskFlags();
  }

  @Get('home-cooking-payment-queue')
  @ApiOperation({
    summary: 'قائمة طلبات الطبخ المنزلي بانتظار تحقق التحويل البنكي',
  })
  async getHomeCookingPaymentQueue(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const { items, total } =
      await this.eventRequestsService.findHomeCookingPaymentPendingForAdmin({
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });
    return {
      items: presentEventRequests(items),
      total,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    };
  }

  @Post('home-cooking-requests/:id/verify-payment')
  @ApiOperation({
    summary: 'تأكيد استلام تحويل طلب طبخ منزلي — يُبلّغ المطبخ بالبدء',
  })
  @HttpCode(HttpStatus.OK)
  async verifyHomeCookingPayment(
    @Param('id') id: string,
    @Request() req: { user: AdminTokenPayload } & { ip?: string; headers?: object },
  ) {
    const updated =
      await this.eventRequestsService.verifyHomeCookingPaymentByAdmin(
        id,
        req.user.sub,
      );
    await this.auditService.log({
      actorId: req.user.sub,
      action: 'home_cooking_payment_verified',
      entityType: 'event_request',
      entityId: id,
      newValue: {
        status: updated.status,
        paymentVerifiedAt: updated.paymentVerifiedAt,
      },
      req: req as { ip?: string; headers?: { 'user-agent'?: string } },
    });
    return updated;
  }

  @Get('home-cooking-completed')
  @ApiOperation({
    summary:
      'أرشيف طلبات الطبخ المنزلي المكتملة (بعد تأكيد استلام العميل) مع رمز الإتمام',
  })
  async getHomeCookingCompleted(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const { items, total } =
      await this.eventRequestsService.findHomeCookingCompletedForAdmin({
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });
    return {
      items,
      total,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    };
  }

  @Get('service-quality-tickets')
  @ApiOperation({ summary: 'قائمة بلاغات الجودة (خاصة بالإدارة)' })
  async listServiceQualityTickets(
    @Query('status') status?: QualityTicketStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.serviceExperienceService.listQualityTicketsForAdmin({
      status,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('service-quality-tickets/:id')
  @ApiOperation({ summary: 'تفاصيل بلاغ جودة (رسالة العميل + المقدّم)' })
  async getServiceQualityTicket(@Param('id') id: string) {
    return this.serviceExperienceService.getQualityTicketByIdForAdmin(id);
  }

  @Get('service-reviews')
  @ApiOperation({
    summary: 'تقييمات الخدمة العامة (نجوم وتعليق) — للإدارة',
  })
  async listServiceReviewsForAdmin(
    @Query('vendorId') vendorId?: string,
    @Query('subjectType') subjectType?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.serviceExperienceService.listServiceReviewsForAdmin({
      vendorId,
      subjectType,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Patch('service-quality-tickets/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'تحديث حالة تذكرة جودة أو ملاحظات الإدارة' })
  async updateServiceQualityTicket(
    @Param('id') id: string,
    @Body() dto: AdminUpdateQualityTicketDto,
  ) {
    return this.serviceExperienceService.updateQualityTicketByAdmin(id, dto);
  }
}
