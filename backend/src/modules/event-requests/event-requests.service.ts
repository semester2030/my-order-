import { randomBytes } from 'crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, QueryFailedError, Repository } from 'typeorm';
import { VendorStatus } from '../vendors/enums/vendor-status.enum';
import { Vendor } from '../vendors/entities/vendor.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import {
  EventRequest,
  EventRequestType,
  EventRequestStatus,
  ChefMealSlot,
  CHEF_BOOKING_TYPES,
  isChefBookingType,
  isPaidServiceEventRequestType,
  PAID_SERVICE_EVENT_REQUEST_TYPES,
  scheduledTimeForChefMealSlot,
  scheduledTimeForHomeCookingPresetSlot,
} from './entities/event-request.entity';
import { CreateEventRequestDto } from './dto/create-event-request.dto';
import { QuoteHomeCookingDto } from './dto/quote-home-cooking.dto';
import { PlatformFeatures } from '../../common/platform-features';
import {
  autoAcceptDeclaredBankTransfer,
  servicePaymentEnabled,
  stcBankMobileTransferEnabled,
} from '../../common/runtime-features';
import { DeclareHomeCookingPaymentDto, ServicePaymentMethod } from './dto/declare-home-cooking-payment.dto';
import { isKitchenExperienceEnabled } from '../kitchen-experience/kitchen-experience.policy';
import { hiddenKitchenCircles, menuOfferPublished, onSiteBookingAvailable, packagePublished } from '../kitchen-experience/scene-publication';
import { buffetEligible } from '../private-events/event-buffet.policy';
import {
  isCashPaymentReference,
  PAYMENT_REF_CASH_PAID,
  PAYMENT_REF_CASH_SELECTED,
  PAYMENT_REF_TRANSFER_DECLARED,
} from './payment-reference.constants';
import { HandoverHomeCookingDto } from './dto/handover-home-cooking.dto';
import { PaymentsService } from '../payments/payments.service';
import { PayoutsService } from '../payouts/payouts.service';
import {
  cashSelectionAllowed,
  presentEventRequest,
  presentEventRequests,
  PresentedEventRequest,
} from './event-request.presenter';

const PG_UNIQUE_VIOLATION = '23505';

function isPostgresUniqueViolation(err: unknown): boolean {
  return (
    err instanceof QueryFailedError &&
    (err as QueryFailedError & { driverError?: { code?: string } })
      .driverError?.code === PG_UNIQUE_VIOLATION
  );
}

@Injectable()
export class EventRequestsService {
  private readonly logger = new Logger(EventRequestsService.name);

  constructor(
    @InjectRepository(EventRequest)
    private readonly eventRequestRepository: Repository<EventRequest>,
    @InjectRepository(Vendor)
    private readonly vendorRepository: Repository<Vendor>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    private readonly configService: ConfigService,
    private readonly paymentsService: PaymentsService,
    private readonly payoutsService: PayoutsService,
    private readonly dataSource: DataSource,
  ) {}

  private async withLockedPaidService(
    where: { id: string; userId?: string; vendorId?: string },
    work: (row: EventRequest, manager: EntityManager) => Promise<PresentedEventRequest>,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const row = await manager.getRepository(EventRequest).findOne({
        where,
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('الطلب غير موجود');
      if (!isPaidServiceEventRequestType(row.requestType)) {
        throw new BadRequestException('هذا الإجراء لطلبات الخدمة المدفوعة فقط');
      }
      return work(row, manager);
    });
  }

  private vendorResponseHours(): number {
    const raw = this.configService.get<string>(
      'EVENT_REQUEST_VENDOR_RESPONSE_HOURS',
      '48',
    );
    const n = Number.parseInt(String(raw), 10);
    if (!Number.isFinite(n) || n < 1 || n > 168) {
      return 48;
    }
    return n;
  }

  /** STC أو كاش — من paymentMethod أو من paymentReference (توافق API قديم) */
  private resolveServicePaymentMethod(
    dto: DeclareHomeCookingPaymentDto,
  ): ServicePaymentMethod {
    if (dto.paymentMethod) {
      return dto.paymentMethod;
    }
    const ref = dto.paymentReference?.trim().toLowerCase() ?? '';
    if (ref === 'cash' || ref === PAYMENT_REF_CASH_PAID.toLowerCase()) {
      return ServicePaymentMethod.CASH;
    }
    return ServicePaymentMethod.STC_BANK;
  }

  private rowPaymentMethod(row: EventRequest): ServicePaymentMethod {
    if (row.paymentMethod === ServicePaymentMethod.CASH) {
      return ServicePaymentMethod.CASH;
    }
    if (row.paymentMethod === ServicePaymentMethod.STC_BANK) {
      return ServicePaymentMethod.STC_BANK;
    }
    if (isCashPaymentReference(row.paymentReference)) {
      return ServicePaymentMethod.CASH;
    }
    return ServicePaymentMethod.STC_BANK;
  }

  /** قبل عرض السعر لأي طلب مدفوع عبر المنصة — يمكن تعطيله مؤقتاً عبر PlatformFeatures. */
  private async assertVendorIbanForPaidServiceQuote(vendorId: string): Promise<void> {
    if (!PlatformFeatures.requireVendorIbanForQuotes) {
      return;
    }
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'iban'],
    });
    const iban = vendor?.iban?.trim().toUpperCase() ?? '';
    if (iban.length < 8) {
      throw new BadRequestException(
        'أدخل رقم الآيبان في ملف المزود قبل عرض السعر — مطلوب لاحقاً لتحويل مستحقاتك بعد إتمام الخدمة',
      );
    }
  }

  /**
   * منع حجز وجبة/تاريخ مزدوج لذبائح/شواء عند قبول دفع أو تحقق إداري.
   */
  private async assertNoChefBookingSlotConflict(
    vendorId: string,
    row: EventRequest,
    excludeRequestId: string,
  ): Promise<void> {
    if (!isChefBookingType(row.requestType)) {
      return;
    }
    if (!row.mealSlot) {
      throw new BadRequestException(
        'طلب ذبائح/شواء بدون وجبة محددة — لا يمكن المتابعة',
      );
    }
    const blocked = await this.eventRequestRepository.exists({
      where: {
        vendorId,
        scheduledDate: row.scheduledDate,
        mealSlot: row.mealSlot,
        requestType: In(CHEF_BOOKING_TYPES),
        id: Not(excludeRequestId),
        status: In([
          EventRequestStatus.PAYMENT_PENDING,
          EventRequestStatus.ACCEPTED,
          EventRequestStatus.READY,
          EventRequestStatus.HANDED_OVER,
        ]),
      },
    });
    if (blocked) {
      throw new ConflictException(
        'هذه الوجبة والتاريخ محجوزان لطلب آخر قيد التنفيذ أو بانتظار تحقق الدفع',
      );
    }
  }

  /** إلغاء تلقائي لطلبات ذبائح/شواء المعلّقة بعد انتهاء respond_by */
  async expireStaleChefBookingRequests(): Promise<number> {
    const r = await this.eventRequestRepository
      .createQueryBuilder()
      .update(EventRequest)
      .set({ status: EventRequestStatus.CANCELLED })
      .where('status = :pending', { pending: EventRequestStatus.PENDING })
      .andWhere('request_type IN (:...types)', { types: CHEF_BOOKING_TYPES })
      .andWhere('respond_by IS NOT NULL')
      .andWhere('respond_by < :now', { now: new Date() })
      .execute();
    return r.affected ?? 0;
  }

  private normalizeHomeCookingTime(raw: string): string {
    const t = raw.trim();
    if (/^\d{2}:\d{2}$/.test(t)) {
      return `${t}:00`;
    }
    if (/^\d{2}:\d{2}:\d{2}$/.test(t)) {
      return t;
    }
    throw new BadRequestException('صيغة وقت غير صالحة');
  }

  async create(
    userId: string,
    dto: CreateEventRequestDto,
  ): Promise<EventRequest> {
    const needsServiceLocation =
      dto.requestType === EventRequestType.POPULAR_COOKING ||
      dto.requestType === EventRequestType.GRILLING;

    if (needsServiceLocation) {
      if (!dto.addressId?.trim()) {
        throw new BadRequestException(
          'عنوان موقع تنفيذ الخدمة مطلوب (طبخ ذبائح أو شواء خارجي)',
        );
      }
    } else {
      const hasDishes = (dto.dishIds?.length ?? 0) > 0;
      const hasCustomDishes = !!dto.customDishNames?.trim();
      if (!hasDishes && !hasCustomDishes) {
        throw new BadRequestException('اكتب ما تريد أو اختر من القائمة');
      }
    }

    let scheduledTime: string;
    let mealSlot: ChefMealSlot | null = null;

    if (isChefBookingType(dto.requestType)) {
      if (dto.mealSlot == null) {
        throw new BadRequestException('يجب اختيار الوجبة: غداء أو عشاء');
      }
      if (dto.mealSlot === ChefMealSlot.BREAKFAST) {
        throw new BadRequestException(
          'وجبة الإفطار متاحة للطبخ المنزلي فقط — اختر غداء أو عشاء',
        );
      }
      mealSlot = dto.mealSlot;
      scheduledTime = scheduledTimeForChefMealSlot(mealSlot);
    } else if (dto.requestType === EventRequestType.HOME_COOKING) {
      if (dto.mealSlot != null) {
        mealSlot = dto.mealSlot;
        scheduledTime = scheduledTimeForHomeCookingPresetSlot(dto.mealSlot);
      } else {
        if (!dto.scheduledTime?.trim()) {
          throw new BadRequestException(
            'اختر وجبة (فطور أو غداء أو عشاء) أو حدّد وقتاً مخصصاً للحجز',
          );
        }
        mealSlot = null;
        scheduledTime = this.normalizeHomeCookingTime(dto.scheduledTime);
      }
    } else {
      throw new BadRequestException('نوع الطلب غير مدعوم');
    }

    const hours = this.vendorResponseHours();
    const respondBy =
      dto.requestType === EventRequestType.POPULAR_COOKING ||
      dto.requestType === EventRequestType.GRILLING
        ? new Date(Date.now() + hours * 60 * 60 * 1000)
        : null;

    const attemptKey = dto.idempotencyKey?.trim() || null;
    if (attemptKey) {
      const existing = await this.eventRequestRepository.findOne({
        where: { userId, idempotencyKey: attemptKey },
      });
      if (existing) {
        this.assertSameChefIntent(existing, dto, scheduledTime, mealSlot);
        return existing;
      }
    }

    const vendor = await this.vendorRepository.findOne({ where: { id: dto.vendorId } });
    if (!vendor) throw new NotFoundException('المطبخ غير موجود');
    if (vendor.registrationStatus !== VendorStatus.APPROVED || vendor.isActive !== true) {
      throw new BadRequestException('هذا المطبخ لا يستقبل حجوزات الآن');
    }
    if (vendor.isAcceptingOrders === false) {
      throw new BadRequestException('المطبخ أوقف استقبال الطلبات مؤقتًا');
    }

    if (isKitchenExperienceEnabled(vendor.id)) {
      const hidden = await hiddenKitchenCircles(this.dataSource.manager, vendor.id);
      if (isChefBookingType(dto.requestType) && !onSiteBookingAvailable(vendor.providerCategory || '', hidden)) {
        throw new BadRequestException('خدمة الحجز غير منشورة لهذا المطبخ الآن');
      }
      const selectedId = dto.offerId || dto.dishIds?.[0] || null;
      if (selectedId) {
        const offer = await this.menuItemRepository.findOne({ where: { id: selectedId, vendorId: dto.vendorId } });
        if (offer && !menuOfferPublished(vendor.providerCategory || '', offer, hidden) && offer.circleKey !== 'buffets') {
          throw new BadRequestException('العرض المختار غير منشور الآن');
        }
      }
      const wantsBuffet = (dto.addOns || []).some((item) => /بوفيه/.test(item.name || ''));
      if (wantsBuffet && (!buffetEligible(vendor) || !packagePublished(vendor, 'buffet', hidden))) {
        throw new BadRequestException('خدمة البوفيه غير منشورة لهذا المطبخ الآن');
      }
    }

    let addOns = dto.addOns?.length ? dto.addOns : null;
    if (dto.requestType === EventRequestType.POPULAR_COOKING && Array.isArray(vendor.popularCookingAddOns)) {
      const allowed = new Map(vendor.popularCookingAddOns.map((item) => [item.name, item.price]));
      addOns = (addOns || [])
        .filter((item) => allowed.has(item.name))
        .map((item) => ({ name: item.name, price: allowed.get(item.name) }));
      if (!addOns.length) addOns = null;
    }

    const selectedOfferId = dto.offerId || dto.dishIds?.[0] || null;
    let offerTitle: string | null = null;
    let offerUnit: string | null = null;
    let dishIds = dto.dishIds?.length ? dto.dishIds : null;
    if (selectedOfferId) {
      const offer = await this.menuItemRepository.findOne({
        where: { id: selectedOfferId, vendorId: dto.vendorId },
      });
      if (!offer) throw new BadRequestException('العرض المختار لا يخص هذا المطبخ');
      if (!offer.isAvailable) throw new BadRequestException('العرض المختار موقوف');
      offerTitle = offer.name;
      offerUnit = offer.saleUnit;
      dishIds = dishIds?.length ? dishIds : [offer.id];
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(EventRequest);
        if (attemptKey) {
          const locked = await repo.findOne({
            where: { userId, idempotencyKey: attemptKey },
            lock: { mode: 'pessimistic_write' },
          });
          if (locked) {
            this.assertSameChefIntent(locked, dto, scheduledTime, mealSlot);
            return locked;
          }
        }
        const entity = repo.create({
          userId,
          vendorId: dto.vendorId,
          addressId: needsServiceLocation ? dto.addressId : null,
          requestType: dto.requestType,
          scheduledDate: dto.scheduledDate,
          scheduledTime,
          mealSlot,
          guestsCount: dto.guestsCount ?? 1,
          addOns,
          dishIds,
          offerId: selectedOfferId,
          offerTitle,
          offerUnit,
          customDishNames: dto.customDishNames?.trim() || null,
          delivery:
            dto.requestType === EventRequestType.HOME_COOKING
              ? (dto.delivery ?? false)
              : null,
          notes: dto.notes?.trim() || null,
          status: EventRequestStatus.PENDING,
          respondBy,
          idempotencyKey: attemptKey,
        });
        return repo.save(entity);
      });
    } catch (e) {
      if (attemptKey && isPostgresUniqueViolation(e)) {
        const existing = await this.eventRequestRepository.findOne({
          where: { userId, idempotencyKey: attemptKey },
        });
        if (existing) {
          this.assertSameChefIntent(existing, dto, scheduledTime, mealSlot);
          return existing;
        }
      }
      if (isPostgresUniqueViolation(e)) {
        throw new ConflictException(
          'لا يمكن إنشاء الطلب: الوجبة والتاريخ محجوزان بالفعل لك أو لهذا الطبّاخ',
        );
      }
      throw e;
    }
  }

  async findByAttemptKey(userId: string, key: string) {
    const row = await this.eventRequestRepository.findOne({
      where: { userId, idempotencyKey: key },
      relations: ['vendor', 'address'],
    });
    if (!row) throw new NotFoundException('لا يوجد حجز لهذا المفتاح');
    return row;
  }

  private normalizeIds(values?: string[] | null) {
    return [...new Set((values || []).map((value) => String(value).trim()).filter(Boolean))].sort();
  }

  private addOnNames(values?: { name: string; price?: number }[] | null) {
    return [...(values || [])]
      .map((item) => String(item.name || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'ar'));
  }

  private addOnsMatch(
    existing?: { name: string; price?: number }[] | null,
    incoming?: { name: string; price?: number }[] | null,
  ) {
    if (JSON.stringify(this.addOnNames(existing)) !== JSON.stringify(this.addOnNames(incoming))) return false;
    const saved = new Map((existing || []).map((item) => [String(item.name || '').trim(), item.price]));
    for (const item of incoming || []) {
      if (item.price == null) continue;
      const name = String(item.name || '').trim();
      if (saved.get(name) != null && Number(saved.get(name)) !== Number(item.price)) return false;
    }
    return true;
  }

  private assertSameChefIntent(
    existing: EventRequest,
    dto: CreateEventRequestDto,
    scheduledTime: string,
    mealSlot: ChefMealSlot | null,
  ) {
    const expectedDelivery =
      dto.requestType === EventRequestType.HOME_COOKING ? (dto.delivery ?? false) : null;
    const expectedAddress =
      dto.requestType === EventRequestType.POPULAR_COOKING || dto.requestType === EventRequestType.GRILLING
        ? (dto.addressId || null)
        : null;
    const expectedOffer = dto.offerId || dto.dishIds?.[0] || null;
    const same =
      existing.vendorId === dto.vendorId &&
      existing.requestType === dto.requestType &&
      String(existing.scheduledDate).slice(0, 10) === String(dto.scheduledDate).slice(0, 10) &&
      String(existing.scheduledTime).slice(0, 5) === String(scheduledTime).slice(0, 5) &&
      (existing.mealSlot || null) === (mealSlot || null) &&
      (existing.guestsCount ?? 1) === (dto.guestsCount ?? 1) &&
      (existing.addressId || null) === expectedAddress &&
      (existing.delivery ?? null) === expectedDelivery &&
      (existing.offerId || null) === expectedOffer &&
      JSON.stringify(this.normalizeIds(existing.dishIds)) === JSON.stringify(this.normalizeIds(dto.dishIds?.length ? dto.dishIds : expectedOffer ? [expectedOffer] : null)) &&
      this.addOnsMatch(existing.addOns, dto.addOns) &&
      (existing.customDishNames || null) === (dto.customDishNames?.trim() || null) &&
      (existing.notes || null) === (dto.notes?.trim() || null);
    if (!same) {
      throw new ConflictException('مفتاح المحاولة مستخدم لتفاصيل حجز مختلفة');
    }
  }

  async findByUser(userId: string): Promise<PresentedEventRequest[]> {
    await this.expireStaleChefBookingRequests();
    const rows = await this.eventRequestRepository.find({
      where: { userId },
      relations: ['vendor', 'address'],
      order: { createdAt: 'DESC' },
    });
    return presentEventRequests(rows);
  }

  async findOneByUser(userId: string, id: string): Promise<PresentedEventRequest> {
    await this.expireStaleChefBookingRequests();
    const row = await this.eventRequestRepository.findOne({
      where: { id, userId },
      relations: ['vendor', 'address'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    return presentEventRequest(row);
  }

  /** طلبات الطبخ المنزلي الواردة للمطبخ */
  async findHomeCookingRequestsForVendor(
    vendorId: string,
  ): Promise<PresentedEventRequest[]> {
    await this.expireStaleChefBookingRequests();
    const rows = await this.eventRequestRepository.find({
      where: { vendorId, requestType: EventRequestType.HOME_COOKING },
      relations: ['user', 'address', 'vendor'],
      order: { createdAt: 'DESC' },
    });
    return presentEventRequests(rows);
  }

  /** طلبات الخدمة المدفوعة (منزلي + ذبائح + شواء) — إجراءات المزود: عرض سعر / جاهز / تسليم. */
  private async loadPaidServiceForVendorOrThrow(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    await this.expireStaleChefBookingRequests();
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, vendorId },
      relations: ['user', 'address', 'vendor'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (!isPaidServiceEventRequestType(row.requestType)) {
      throw new BadRequestException('هذا المسار لطلبات الخدمة المدفوعة فقط');
    }
    return row;
  }

  async quoteHomeCookingByVendor(
    vendorId: string,
    requestId: string,
    dto: QuoteHomeCookingDto,
  ): Promise<EventRequest> {
    await this.assertVendorIbanForPaidServiceQuote(vendorId);
    await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    const amt = Number(dto.quotedAmount);
    if (!Number.isFinite(amt) || amt < 0.01) {
      throw new BadRequestException('المبلغ غير صالح');
    }
    const currentQuote = await this.eventRequestRepository.findOne({
      where: { id: requestId, vendorId },
    });
    if (
      currentQuote &&
      currentQuote.status === EventRequestStatus.QUOTED &&
      Number(currentQuote.quotedAmount) === amt
    ) {
      return currentQuote;
    }
    const res = await this.eventRequestRepository.update(
      {
        id: requestId,
        vendorId,
        requestType: In(PAID_SERVICE_EVENT_REQUEST_TYPES),
        status: EventRequestStatus.PENDING,
      },
      {
        status: EventRequestStatus.QUOTED,
        quotedAmount: amt.toFixed(2),
        quoteNotes: dto.quoteNotes?.trim() || null,
        quotedAt: new Date(),
      },
    );
    if (!res.affected) {
      const current = await this.eventRequestRepository.findOne({
        where: { id: requestId, vendorId },
        select: ['id', 'status', 'requestType', 'quotedAmount'],
      });
      if (!current) {
        throw new ConflictException(
          'لا يمكن عرض السعر: الطلب غير موجود أو غير مرتبط بهذا المزوّد',
        );
      }
      if (
        current.status === EventRequestStatus.QUOTED &&
        Number(current.quotedAmount) === amt
      ) {
        const replayed = await this.eventRequestRepository.findOne({
          where: { id: requestId, vendorId },
        });
        return replayed!;
      }
      if (current.status !== EventRequestStatus.PENDING) {
        throw new ConflictException(
          `لا يمكن عرض السعر في الحالة الحالية (${current.status}) — يُقبل فقط من «قيد الانتظار»`,
        );
      }
      throw new ConflictException(
        'لا يمكن عرض السعر: نوع الطلب لا يدخل في مسار الخدمة المدفوعة',
      );
    }
    return this.reloadEventRequestOrThrow(requestId);
  }

  async rejectHomeCookingByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    const cancellable = new Set<EventRequestStatus>([
      EventRequestStatus.PENDING,
      EventRequestStatus.QUOTED,
      EventRequestStatus.PAYMENT_PENDING,
    ]);
    if (!cancellable.has(row.status)) {
      throw new ConflictException('لا يمكن الرفض في هذه الحالة');
    }
    row.status = EventRequestStatus.REJECTED;
    return this.eventRequestRepository.save(row);
  }

  async markHomeCookingReadyByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    if (row.status !== EventRequestStatus.ACCEPTED) {
      throw new ConflictException(
        'يمكن تمييز «جاهز» بعد تأكيد الدفع فقط',
      );
    }
    row.status = EventRequestStatus.READY;
    row.readyAt = new Date();
    return this.eventRequestRepository.save(row);
  }

  /**
   * تأكيد تسليم الطلب من المطبخ — سواء استلمه العميل شخصياً أو مندوب/وسيط.
   * ينتقل إلى handed_over حتى يؤكد العميل الاستلام ويُصدر رمز الإتمام.
   */
  async markHomeCookingHandedOverByVendor(
    vendorId: string,
    requestId: string,
    dto?: HandoverHomeCookingDto,
  ): Promise<EventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    if (row.status !== EventRequestStatus.READY) {
      throw new ConflictException(
        'يمكن تأكيد التسليم بعد تمييز الطلب كجاهز فقط',
      );
    }
    row.status = EventRequestStatus.HANDED_OVER;
    row.handedOverAt = new Date();
    row.handoverNotes = dto?.handoverNotes?.trim() || null;
    return this.eventRequestRepository.save(row);
  }

  private generateCompletionCertificateCode(): string {
    const d = new Date();
    const y = String(d.getFullYear()).slice(-2);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const rand = randomBytes(5).toString('hex').toUpperCase();
    return `HC-${y}${m}${day}-${rand}`;
  }

  /** تأكيد استلام العميل — إغلاق الطلب برمز إتمام فريد (للإدارة والعميل). */
  async confirmHomeCookingReceiptByCustomer(
    userId: string,
    requestId: string,
  ): Promise<EventRequest> {
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, userId },
      relations: ['vendor', 'address'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (!isPaidServiceEventRequestType(row.requestType)) {
      throw new BadRequestException('هذا الإجراء لطلبات الخدمة المدفوعة فقط');
    }
    if (row.status !== EventRequestStatus.HANDED_OVER) {
      throw new ConflictException(
        'يمكن تأكيد الاستلام بعد أن يؤكد مقدّم الخدمة التسليم فقط',
      );
    }
    for (let attempt = 0; attempt < 20; attempt++) {
      row.completionCertificateCode = this.generateCompletionCertificateCode();
      row.status = EventRequestStatus.COMPLETED;
      row.completedAt = new Date();
      try {
        const saved = await this.eventRequestRepository.save(row);
        this.scheduleVendorPayoutAfterHomeCookingCompleted(saved);
        return saved;
      } catch (e) {
        if (!isPostgresUniqueViolation(e)) {
          throw e;
        }
        row.status = EventRequestStatus.HANDED_OVER;
        row.completedAt = null;
        row.completionCertificateCode = null;
      }
    }
    throw new ConflictException(
      'تعذّر إنشاء رمز إتمام فريد، يرجى المحاولة لاحقاً',
    );
  }

  /**
   * بعد إغلاق الطبخ المنزلي: تسجيل طلب تحويل للمقدّم (بوابة mock = إكمال في DB).
   * لا يُعاد رمي الخطأ للعميل — يُسجَّل فقط لإعادة محاولة تشغيلية لاحقاً.
   */
  private scheduleVendorPayoutAfterHomeCookingCompleted(row: EventRequest): void {
    void (async () => {
      try {
        await this.recordVendorPayoutAfterHomeCookingCompleted(row);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `paid_service_event_request payout failed (eventRequest=${row.id}): ${msg}`,
        );
      }
    })();
  }

  private async recordVendorPayoutAfterHomeCookingCompleted(
    row: EventRequest,
  ): Promise<void> {
    if (!isPaidServiceEventRequestType(row.requestType)) {
      return;
    }
    if (!row.vendorId) {
      return;
    }
    if (row.quotedAmount == null) {
      return;
    }
    const total = Number.parseFloat(String(row.quotedAmount));
    if (!Number.isFinite(total) || total < 0.01) {
      return;
    }
    const shareRaw = this.configService.get<string>(
      'HOME_COOKING_VENDOR_SHARE_PERCENT',
      '100',
    );
    const shareParsed = Number.parseFloat(String(shareRaw));
    const sharePct =
      Number.isFinite(shareParsed) && shareParsed >= 0 && shareParsed <= 100
        ? shareParsed
        : 100;
    const vendorAmount =
      Math.round(((total * sharePct) / 100) * 100) / 100;
    if (vendorAmount < 0.01) {
      return;
    }
    const idempotencyKey =
      row.requestType === EventRequestType.HOME_COOKING
        ? `home_cooking_complete:${row.id}`
        : `chef_service_complete:${row.id}`;
    await this.payoutsService.createPayoutRequest({
      vendorId: row.vendorId,
      amount: vendorAmount,
      idempotencyKey,
      sourceType: 'event_request',
      sourceId: row.id,
      meta: {
        eventRequestId: row.id,
        requestType: row.requestType,
        completionCertificateCode: row.completionCertificateCode,
        quotedAmountTotal: total,
        vendorSharePercent: sharePct,
      },
      requireVendorIban: PlatformFeatures.requireVendorIbanForPayout,
    });
  }

  async findHomeCookingCompletedForAdmin(opts: {
    page?: number;
    limit?: number;
  }): Promise<{ items: EventRequest[]; total: number }> {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const [items, total] = await this.eventRequestRepository.findAndCount({
      where: {
        requestType: In(PAID_SERVICE_EVENT_REQUEST_TYPES),
        status: EventRequestStatus.COMPLETED,
      },
      relations: ['user', 'vendor', 'address'],
      order: { completedAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit,
    });
    return { items, total };
  }

  async declareHomeCookingPaymentByCustomer(
    userId: string,
    requestId: string,
    dto: DeclareHomeCookingPaymentDto,
  ): Promise<PresentedEventRequest> {
    if (!servicePaymentEnabled()) {
      throw new BadRequestException('خدمة الدفع متوقفة مؤقتاً');
    }
    const method = this.resolveServicePaymentMethod(dto);
    if (method === ServicePaymentMethod.STC_BANK && !stcBankMobileTransferEnabled()) {
      throw new BadRequestException('تحويل STC Bank متوقف مؤقتاً');
    }
    return this.withLockedPaidService({ id: requestId, userId }, async (row, manager) => {
      if (
        (row.status === EventRequestStatus.PAYMENT_PENDING ||
          row.status === EventRequestStatus.ACCEPTED) &&
        this.rowPaymentMethod(row) === method
      ) {
        return presentEventRequest(row);
      }
      if (row.status !== EventRequestStatus.QUOTED) {
        throw new ConflictException(
          'يمكن اختيار وسيلة الدفع بعد استلام عرض السعر فقط',
        );
      }
      if (row.quotedAmount == null) {
        throw new ConflictException('لا يوجد سعر معروض');
      }
      if (method === ServicePaymentMethod.CASH && !cashSelectionAllowed(row)) {
        throw new BadRequestException('الدفع نقدًا غير متاح لهذا المطبخ حاليًا');
      }
      await this.paymentsService.assertNoBlockingHomeCookingCardPayment(row.id);

      let ref: string;
      if (method === ServicePaymentMethod.CASH) {
        ref = PAYMENT_REF_CASH_SELECTED;
      } else {
        const trimmed = dto.paymentReference?.trim();
        ref =
          trimmed && trimmed.length > 0
            ? trimmed
            : PAYMENT_REF_TRANSFER_DECLARED;
      }

      row.paymentMethod = method;
      row.paymentReference = ref;
      row.cashPaidDeclaredAt = null;
      const extra = dto.notes?.trim();
      if (extra) {
        row.notes = row.notes
          ? `${row.notes}\n[إعلان دفع]: ${extra}`
          : `[إعلان دفع]: ${extra}`;
      }

      if (method === ServicePaymentMethod.CASH) {
        row.paymentDeclaredAt = null;
        row.paymentVerifiedAt = null;
        row.status = EventRequestStatus.PAYMENT_PENDING;
      } else if (autoAcceptDeclaredBankTransfer()) {
        await this.assertNoChefBookingSlotConflict(row.vendorId, row, row.id);
        row.paymentDeclaredAt = new Date();
        row.status = EventRequestStatus.ACCEPTED;
        row.paymentVerifiedAt = new Date();
        row.paymentVerifiedByAdminId = null;
      } else {
        row.paymentDeclaredAt = new Date();
        row.status = EventRequestStatus.PAYMENT_PENDING;
      }

      const saved = await manager.save(row);
      return presentEventRequest(saved);
    });
  }

  /** المزوّد يؤكد استلام الدفع (STC أو كاش) — يبدأ التنفيذ */
  async acceptCashOrderByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<PresentedEventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    if (this.rowPaymentMethod(row) !== ServicePaymentMethod.CASH) {
      throw new BadRequestException('هذا الإجراء لطلبات الدفع نقداً فقط');
    }
    if (row.status === EventRequestStatus.ACCEPTED && this.rowPaymentMethod(row) === ServicePaymentMethod.CASH) {
      return presentEventRequest(row);
    }
    if (row.status !== EventRequestStatus.PAYMENT_PENDING) {
      throw new ConflictException('الطلب ليس بانتظار قبول الدفع نقداً');
    }
    await this.assertNoChefBookingSlotConflict(row.vendorId, row, row.id);
    row.status = EventRequestStatus.ACCEPTED;
    const saved = await this.eventRequestRepository.save(row);
    return presentEventRequest(saved);
  }

  async declareCashPaidByCustomer(
    userId: string,
    requestId: string,
  ): Promise<PresentedEventRequest> {
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, userId },
      relations: ['vendor', 'address'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (this.rowPaymentMethod(row) !== ServicePaymentMethod.CASH) {
      throw new BadRequestException('هذا الإجراء لطلبات الدفع نقداً فقط');
    }
    const allowed: EventRequestStatus[] = [
      EventRequestStatus.ACCEPTED,
      EventRequestStatus.READY,
      EventRequestStatus.HANDED_OVER,
    ];
    if (!allowed.includes(row.status)) {
      throw new ConflictException(
        'يمكن إعلان تم الدفع بعد قبول المزود للطلب وبدء التنفيذ',
      );
    }
    if (row.cashPaidDeclaredAt) {
      return presentEventRequest(row);
    }
    row.cashPaidDeclaredAt = new Date();
    row.paymentDeclaredAt = row.cashPaidDeclaredAt;
    row.paymentReference = PAYMENT_REF_CASH_PAID;
    const saved = await this.eventRequestRepository.save(row);
    return presentEventRequest(saved);
  }

  async confirmServicePaymentByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<PresentedEventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    const method = this.rowPaymentMethod(row);

    if (method === ServicePaymentMethod.CASH) {
      const allowed: EventRequestStatus[] = [
        EventRequestStatus.ACCEPTED,
        EventRequestStatus.READY,
        EventRequestStatus.HANDED_OVER,
        EventRequestStatus.COMPLETED,
      ];
      if (!allowed.includes(row.status)) {
        throw new ConflictException('الطلب لم يُقبل للتنفيذ بعد');
      }
      if (!row.cashPaidDeclaredAt) {
        throw new ConflictException('بانتظار إعلان العميل تم الدفع');
      }
      if (row.paymentVerifiedAt) {
        return presentEventRequest(row);
      }
      row.paymentVerifiedAt = new Date();
      row.paymentVerifiedByAdminId = null;
      const saved = await this.eventRequestRepository.save(row);
      return presentEventRequest(saved);
    }

    if (row.status === EventRequestStatus.ACCEPTED && row.paymentVerifiedAt) {
      return presentEventRequest(row);
    }
    if (row.status !== EventRequestStatus.PAYMENT_PENDING) {
      throw new ConflictException('الطلب ليس بانتظار تأكيد استلام التحويل');
    }
    await this.assertNoChefBookingSlotConflict(row.vendorId, row, row.id);
    row.status = EventRequestStatus.ACCEPTED;
    row.paymentVerifiedAt = new Date();
    row.paymentVerifiedByAdminId = null;
    const saved = await this.eventRequestRepository.save(row);
    return presentEventRequest(saved);
  }

  async findHomeCookingPaymentPendingForAdmin(opts: {
    page?: number;
    limit?: number;
  }): Promise<{ items: EventRequest[]; total: number }> {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const [items, total] = await this.eventRequestRepository.findAndCount({
      where: [
        {
          requestType: In(PAID_SERVICE_EVENT_REQUEST_TYPES),
          status: EventRequestStatus.PAYMENT_PENDING,
        },
        {
          requestType: In(PAID_SERVICE_EVENT_REQUEST_TYPES),
          status: EventRequestStatus.ACCEPTED,
          paymentMethod: 'cash',
        },
      ],
      relations: ['user', 'vendor', 'address'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit,
    });
    return { items, total };
  }

  async verifyHomeCookingPaymentByAdmin(
    requestId: string,
    adminId: string,
  ): Promise<EventRequest> {
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, requestType: In(PAID_SERVICE_EVENT_REQUEST_TYPES) },
      relations: ['user', 'vendor', 'address'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (this.rowPaymentMethod(row) === ServicePaymentMethod.CASH) {
      throw new ConflictException(
        'طلب النقد للمتابعة فقط. لا يُختم الاستلام قبل إعلان العميل، والتأكيد لصاحب صلاحية النقد',
      );
    }
    if (row.status === EventRequestStatus.ACCEPTED && row.paymentVerifiedAt) {
      return row;
    }
    if (row.status !== EventRequestStatus.PAYMENT_PENDING) {
      throw new ConflictException('الطلب ليس بانتظار تحقق التحويل');
    }
    if (!row.paymentDeclaredAt) {
      throw new ConflictException('لا يمكن تحقق التحويل قبل إعلان العميل');
    }
    await this.assertNoChefBookingSlotConflict(
      row.vendorId,
      row,
      row.id,
    );
    row.status = EventRequestStatus.ACCEPTED;
    row.paymentVerifiedAt = new Date();
    row.paymentVerifiedByAdminId = adminId;
    return this.eventRequestRepository.save(row);
  }

  private async reloadEventRequestOrThrow(id: string): Promise<EventRequest> {
    const row = await this.eventRequestRepository.findOne({
      where: { id },
      relations: ['user', 'address', 'vendor'],
    });
    if (!row) throw new NotFoundException();
    return row;
  }

  /** قائمة حجوزات الذبائح/الشواء الواردة للطبّاخ */
  async findChefBookingsForVendor(vendorId: string): Promise<EventRequest[]> {
    await this.expireStaleChefBookingRequests();
    const rows = await this.eventRequestRepository.find({
      where: {
        vendorId,
        requestType: In(CHEF_BOOKING_TYPES),
      },
      relations: ['user', 'address', 'vendor'],
      order: { createdAt: 'DESC' },
    });
    return presentEventRequests(rows) as unknown as EventRequest[];
  }

  private async loadChefBookingOrThrow(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    await this.expireStaleChefBookingRequests();
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, vendorId },
      relations: ['user', 'address', 'vendor'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (!CHEF_BOOKING_TYPES.includes(row.requestType)) {
      throw new BadRequestException(
        'هذا المسار مخصص لطلبات طبخ الذبائح والشواء فقط',
      );
    }
    return row;
  }

  async acceptChefBookingByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    await this.loadChefBookingOrThrow(vendorId, requestId);
    throw new BadRequestException(
      'لم يعد القبول المباشر متاحاً — أرسل عرض سعر من تطبيق الطبّاخ؛ يصبح الحجز مؤكداً بعد دفع العميل عبر التطبيق.',
    );
  }

  async rejectChefBookingByVendor(
    vendorId: string,
    requestId: string,
  ): Promise<EventRequest> {
    const row = await this.loadPaidServiceForVendorOrThrow(vendorId, requestId);
    if (!isChefBookingType(row.requestType)) {
      throw new BadRequestException(
        'هذا المسار مخصص لحجوزات طبخ الذبائح والشواء فقط',
      );
    }
    const cancellable = new Set<EventRequestStatus>([
      EventRequestStatus.PENDING,
      EventRequestStatus.QUOTED,
      EventRequestStatus.PAYMENT_PENDING,
    ]);
    if (!cancellable.has(row.status)) {
      throw new ConflictException('لا يمكن الرفض في هذه الحالة');
    }
    row.status = EventRequestStatus.REJECTED;
    return this.eventRequestRepository.save(row);
  }

  /** إلغاء من العميل — الطبخ المنزلي: قبل التحضير؛ الذبائح/الشوي: pending فقط */
  async cancelByCustomer(userId: string, requestId: string): Promise<EventRequest> {
    await this.expireStaleChefBookingRequests();
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, userId },
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    const homeCancellable = new Set<EventRequestStatus>([
      EventRequestStatus.PENDING,
      EventRequestStatus.QUOTED,
      EventRequestStatus.PAYMENT_PENDING,
    ]);
    if (row.requestType === EventRequestType.HOME_COOKING) {
      if (!homeCancellable.has(row.status)) {
        throw new ConflictException(
          'يمكن إلغاء طلب الطبخ المنزلي قبل بدء التحضير فقط',
        );
      }
    } else if (isChefBookingType(row.requestType)) {
      const chefCancellable = new Set<EventRequestStatus>([
        EventRequestStatus.PENDING,
        EventRequestStatus.QUOTED,
        EventRequestStatus.PAYMENT_PENDING,
      ]);
      if (!chefCancellable.has(row.status)) {
        throw new ConflictException(
          'يمكن إلغاء حجز الذبائح/الشواء قبل قبول الدفع أو بدء التنفيذ فقط',
        );
      }
    } else if (row.status !== EventRequestStatus.PENDING) {
      throw new ConflictException('يمكن إلغاء الطلبات قيد الانتظار فقط');
    }
    row.status = EventRequestStatus.CANCELLED;
    return this.eventRequestRepository.save(row);
  }

  /**
   * تأكيد إتمام خدمة حجز الطبّاخ (ذبائح/شواء) من العميل — بعد قبول المقدّم.
   * يُمكّن التقييم والبلاغات بنفس مسار الطبخ المنزلي (حالة completed).
   */
  async confirmChefServiceCompletionByCustomer(
    userId: string,
    requestId: string,
  ): Promise<EventRequest> {
    await this.expireStaleChefBookingRequests();
    const row = await this.eventRequestRepository.findOne({
      where: { id: requestId, userId },
      relations: ['vendor', 'address'],
    });
    if (!row) {
      throw new NotFoundException('الطلب غير موجود');
    }
    if (!isChefBookingType(row.requestType)) {
      throw new BadRequestException(
        'هذا الإجراء لحجوزات طبخ الذبائح والشواء فقط',
      );
    }
    if (row.status === EventRequestStatus.COMPLETED) {
      return row;
    }
    if (row.status !== EventRequestStatus.ACCEPTED) {
      throw new ConflictException(
        'يمكن تأكيد إتمام الخدمة بعد قبول الطبّاخ فقط',
      );
    }
    const quoted = row.quotedAmount != null && String(row.quotedAmount).trim() !== '';
    if (quoted) {
      throw new ConflictException(
        'هذا الحجز يمر بمسار الدفع والتسليم — انتظر حتى يؤكد الطبّاخ التسليم ثم استخدم «تأكيد الاستلام» من تفاصيل الحجز',
      );
    }
    row.status = EventRequestStatus.COMPLETED;
    row.completedAt = new Date();
    return this.eventRequestRepository.save(row);
  }
}
