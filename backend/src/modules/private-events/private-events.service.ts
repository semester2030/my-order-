import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { EventOffer } from './entities/event-offer.entity';
import { PrivateEventRequest } from './entities/private-event-request.entity';
import { PrivateEventBookingEvent } from './entities/private-event-booking-event.entity';
import { CreatePrivateEventRequestDto } from './dto/create-private-event-request.dto';
import { CreateEventOfferDto } from './dto/create-event-offer.dto';
import { AcceptQuoteDto } from './dto/accept-quote.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { Vendor } from '../vendors/entities/vendor.entity';
import { toPublicVendor } from '../vendors/public-vendor.presenter';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { KitchenCircle } from '../kitchen-experience/entities/kitchen-circle.entity';
import { eventOfferCircle, sceneClassification } from '../kitchen-experience/kitchen-experience.policy';
import { hiddenKitchenCircles, menuOfferPublished, packagePublished } from '../kitchen-experience/scene-publication';
import {
  buffetEligible,
  canManageEventOffers,
  clarifyBookingOfferTerms,
  declaredPackageTotal,
  menuItemBookingQuote,
  packageBookingTerms,
  packageHasDeclaredPrice,
  packageSaleUnit,
} from './event-buffet.policy';

@Injectable()
export class PrivateEventsService {
  constructor(
    @InjectRepository(EventOffer)
    private readonly eventOfferRepository: Repository<EventOffer>,
    @InjectRepository(PrivateEventRequest)
    private readonly privateEventRequestRepository: Repository<PrivateEventRequest>,
    @InjectRepository(PrivateEventBookingEvent)
    private readonly bookingEvents: Repository<PrivateEventBookingEvent>,
    @InjectRepository(Vendor)
    private readonly vendorRepository: Repository<Vendor>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectRepository(KitchenCircle)
    private readonly circleRepository: Repository<KitchenCircle>,
    private readonly notifications: NotificationsService,
  ) {}

  async getVendorEventOffers(vendorId: string): Promise<EventOffer[]> {
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المقدم غير موجود');
    const offers = await this.eventOfferRepository.find({
      where: { vendorId, isActive: true },
      order: { serviceType: 'ASC', eventType: 'ASC' },
    });
    if (buffetEligible(vendor)) return offers;
    return offers.filter((offer) => offer.serviceType !== 'buffet');
  }

  async getPublicVendorEventOffers(vendorId: string) {
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المقدم غير موجود');
    const hidden = await hiddenKitchenCircles(this.circleRepository.manager, vendor.id);
    const offers = (await this.getVendorEventOffers(vendorId)).filter((offer) =>
      packagePublished(vendor, offer.serviceType, hidden),
    );
    return offers.map((offer) => ({
      id: offer.id,
      vendorId: offer.vendorId,
      serviceType: offer.serviceType,
      eventType: offer.eventType,
      title: offer.title,
      description: offer.description,
      pricePerPerson: offer.pricePerPerson,
      priceTotal: offer.priceTotal,
      minGuests: offer.minGuests,
      maxGuests: offer.maxGuests,
      isActive: offer.isActive,
      sortOrder: offer.sortOrder,
      image: offer.image,
      galleryImages: offer.galleryImages,
      clipPlaybackUrl: offer.clipPlaybackUrl,
      clipThumbnailUrl: offer.clipThumbnailUrl,
    }));
  }

  async createEventOffer(vendorId: string, dto: CreateEventOfferDto): Promise<EventOffer> {
    const vendor = await this.requireOfferManager(vendorId);
    const offer = this.eventOfferRepository.create({
      vendorId: vendor.id,
      serviceType: dto.serviceType,
      eventType: dto.eventType,
      title: dto.title?.trim() || null,
      description: dto.description?.trim() || null,
      pricePerPerson: dto.pricePerPerson ?? null,
      priceTotal: dto.priceTotal ?? null,
      minGuests: dto.minGuests ?? 1,
      maxGuests: dto.maxGuests ?? null,
      isActive: dto.isActive ?? true,
      image: dto.image?.trim() || null,
      galleryImages: this.checkedGallery(dto.image, dto.galleryImages),
      clipPlaybackUrl: dto.clipPlaybackUrl?.trim() || null,
      clipThumbnailUrl: dto.clipThumbnailUrl?.trim() || null,
      sortOrder: 0,
    });
    const last = await this.eventOfferRepository.find({
      where: { vendorId: vendor.id },
      order: { sortOrder: 'DESC' },
      take: 1,
    });
    offer.sortOrder = (last[0]?.sortOrder ?? 0) + 1;
    return this.eventOfferRepository.save(offer);
  }

  async updateEventOffer(
    vendorId: string,
    offerId: string,
    dto: Partial<CreateEventOfferDto>,
  ): Promise<EventOffer> {
    await this.requireOfferManager(vendorId);
    const offer = await this.eventOfferRepository.findOne({ where: { id: offerId, vendorId } });
    if (!offer) throw new NotFoundException('العرض غير موجود');
    if (dto.serviceType != null) offer.serviceType = dto.serviceType;
    if (dto.eventType != null) offer.eventType = dto.eventType;
    if (dto.title !== undefined) offer.title = dto.title?.trim() || null;
    if (dto.description !== undefined) offer.description = dto.description?.trim() || null;
    if (dto.pricePerPerson !== undefined) offer.pricePerPerson = dto.pricePerPerson;
    if (dto.priceTotal !== undefined) offer.priceTotal = dto.priceTotal;
    if (dto.minGuests != null) offer.minGuests = dto.minGuests;
    if (dto.maxGuests !== undefined) offer.maxGuests = dto.maxGuests;
    if (dto.isActive !== undefined) offer.isActive = dto.isActive;
    if (dto.image !== undefined) offer.image = dto.image?.trim() || null;
    if (dto.galleryImages !== undefined || dto.image !== undefined) {
      offer.galleryImages = this.checkedGallery(
        dto.image !== undefined ? dto.image : offer.image,
        dto.galleryImages !== undefined ? dto.galleryImages : offer.galleryImages,
      );
    }
    if (dto.clipPlaybackUrl !== undefined) offer.clipPlaybackUrl = dto.clipPlaybackUrl?.trim() || null;
    if (dto.clipThumbnailUrl !== undefined) offer.clipThumbnailUrl = dto.clipThumbnailUrl?.trim() || null;
    return this.eventOfferRepository.save(offer);
  }

  async deleteEventOffer(vendorId: string, offerId: string): Promise<void> {
    await this.requireOfferManager(vendorId);
    const result = await this.eventOfferRepository.delete({ id: offerId, vendorId });
    if (result.affected === 0) throw new NotFoundException('العرض غير موجود');
  }

  async getVendorEventOffersForManagement(vendorId: string): Promise<EventOffer[]> {
    await this.requireOfferManager(vendorId);
    return this.eventOfferRepository.find({
      where: { vendorId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  }

  async setCookBuffetChoice(vendorId: string, offersEventBuffet: boolean) {
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المقدم غير موجود');
    if (vendor.providerCategory !== 'home_cooking') {
      throw new ForbiddenException('مفتاح البوفيه مخصص للمطبخ المنزلي');
    }
    await this.vendorRepository.update(vendorId, { offersEventBuffet });
    const updated = await this.vendorRepository.findOneByOrFail({ id: vendorId });
    return this.buffetStatus(updated);
  }

  async buffetStatus(vendor: Vendor) {
    const packages = await this.eventOfferRepository.find({ where: { vendorId: vendor.id } });
    const hidden = await hiddenKitchenCircles(this.circleRepository.manager, vendor.id);
    const published = packages.filter((offer) =>
      offer.isActive && offer.serviceType === 'buffet' && packagePublished(vendor, 'buffet', hidden),
    );
    return {
      vendorId: vendor.id,
      providerCategory: vendor.providerCategory,
      offersEventBuffet: vendor.offersEventBuffet === true,
      adminSuspended: vendor.eventBuffetAdminSuspended === true,
      adminReason: vendor.eventBuffetAdminReason,
      adminActorId: vendor.eventBuffetAdminActorId,
      adminActorName: vendor.eventBuffetAdminActorName,
      adminDecidedAt: vendor.eventBuffetAdminAt,
      eligible: buffetEligible(vendor),
      publishedBuffetCount: published.length,
      visible: published.length > 0,
      packages: packages.map((offer) => ({
        id: offer.id,
        title: offer.title,
        serviceType: offer.serviceType,
        isActive: offer.isActive,
        pricePerPerson: offer.pricePerPerson,
        priceTotal: offer.priceTotal,
        minGuests: offer.minGuests,
      })),
    };
  }

  async previewBookingQuote(vendorId: string, offerId: string, guestsCount: number) {
    const guests = Number.isFinite(guestsCount) && guestsCount > 0 ? guestsCount : 1;
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المقدم غير موجود');
    if (vendor.registrationStatus !== 'approved' || !vendor.isActive) {
      throw new BadRequestException('هذا المطبخ لا يستقبل حجوزات الآن');
    }
    const eventOffer = await this.eventOfferRepository.findOne({ where: { id: offerId, vendorId } });
    if (eventOffer) {
      await this.assertPublishedEventOffer(vendor, eventOffer);
      const amount = declaredPackageTotal(eventOffer, guests);
      return {
        priceMode: packageHasDeclaredPrice(eventOffer) ? 'priced' : 'quote',
        quotedAmount: amount,
        offerUnit: packageSaleUnit(eventOffer),
        offerTitle: eventOffer.title || eventOffer.serviceType,
        guestsCount: guests,
      };
    }
    const menuOffer = await this.menuItemRepository.findOne({ where: { id: offerId, vendorId } });
    await this.assertPublishedMenuBooking(vendor, menuOffer);
    const quote = menuItemBookingQuote(menuOffer!, guests);
    return {
      priceMode: quote.priceMode,
      quotedAmount: quote.amount,
      offerUnit: quote.unit,
      offerTitle: menuOffer!.name,
      guestsCount: guests,
    };
  }

  async findByAttemptKey(userId: string, key: string) {
    const row = await this.privateEventRequestRepository.findOne({
      where: { userId, idempotencyKey: key },
      relations: ['vendor', 'address'],
    });
    if (!row) throw new NotFoundException('لا يوجد حجز لهذا المفتاح');
    return this.presentBookingTerms(row);
  }

  async createPrivateEventRequest(userId: string, dto: CreatePrivateEventRequestDto): Promise<PrivateEventRequest> {
    if (!dto.services?.length) throw new BadRequestException('اختر خدمة واحدة على الأقل');
    const key = dto.idempotencyKey?.trim() || null;

    try {
      let createdNow = false;
      const saved = await this.privateEventRequestRepository.manager.transaction(async (manager) => {
      const repo = manager.getRepository(PrivateEventRequest);
      if (key) {
        const existing = await repo.findOne({
          where: { userId, idempotencyKey: key },
          lock: { mode: 'pessimistic_write' },
        });
        if (existing) {
          await this.assertSameBookingIntentAfterOffer(existing, dto, manager);
          return existing;
        }
      }

      const vendor = await manager.getRepository(Vendor).findOne({ where: { id: dto.vendorId } });
      if (!vendor) throw new NotFoundException('المقدم غير موجود');
      if (vendor.registrationStatus !== 'approved' || !vendor.isActive) {
        throw new BadRequestException('هذا المطبخ لا يستقبل حجوزات الآن');
      }
      if (vendor.isAcceptingOrders === false) {
        throw new BadRequestException('المطبخ أوقف استقبال الطلبات مؤقتًا');
      }

      let offerTitle: string | null = null;
      let offerUnit: string | null = null;
      let offerTerms: string | null = null;
      let priceMode: string | null = null;
      let quotedAmount: number | null = null;
      let wantsBuffet = (dto.services || []).some((service) => service.serviceType === 'buffet');

      if (dto.offerId) {
        const eventOffer = await manager.getRepository(EventOffer).findOne({
          where: { id: dto.offerId, vendorId: dto.vendorId },
        });
        if (eventOffer) {
          await this.assertPublishedEventOffer(vendor, eventOffer, manager);
          this.applyOfferServices(dto, eventOffer);
          if (eventOffer.serviceType === 'buffet') wantsBuffet = true;
          else if ((dto.services || []).some((service) => service.serviceType === 'buffet')) wantsBuffet = true;
          if (dto.guestsCount < eventOffer.minGuests) {
            throw new BadRequestException(`الحد الأدنى ${eventOffer.minGuests} ضيوف`);
          }
          if (eventOffer.maxGuests != null && dto.guestsCount > eventOffer.maxGuests) {
            throw new BadRequestException(`الحد الأعلى ${eventOffer.maxGuests} ضيوف`);
          }
          offerTitle = eventOffer.title || eventOffer.serviceType;
          offerUnit = packageSaleUnit(eventOffer);
          offerTerms = packageBookingTerms(eventOffer, dto.guestsCount);
          priceMode = packageHasDeclaredPrice(eventOffer) ? 'priced' : 'quote';
          quotedAmount = declaredPackageTotal(eventOffer, dto.guestsCount);
          this.assertCustomerConsent(dto, {
            priceMode,
            quotedAmount,
            offerUnit,
            guestsCount: dto.guestsCount,
          });
        } else {
          const menuOffer = await manager.getRepository(MenuItem).findOne({
            where: { id: dto.offerId, vendorId: dto.vendorId },
          });
          await this.assertPublishedMenuBooking(vendor, menuOffer, manager);
          offerTitle = menuOffer!.name;
          const quote = menuItemBookingQuote(menuOffer!, dto.guestsCount);
          offerUnit = quote.unit;
          offerTerms = menuOffer!.description || menuOffer!.ingredients || null;
          priceMode = quote.priceMode;
          quotedAmount = quote.amount;
          this.assertCustomerConsent(dto, {
            priceMode,
            quotedAmount,
            offerUnit,
            guestsCount: dto.guestsCount,
          });
        }
      } else if (vendor.providerCategory === 'home_cooking') {
        throw new BadRequestException('حدد باقة البوفيه');
      } else {
        priceMode = 'quote';
        quotedAmount = null;
      }

      if (wantsBuffet && !buffetEligible(vendor)) {
        throw new BadRequestException('خدمة البوفيه غير متاحة لهذا المطبخ الآن');
      }
      if (wantsBuffet) {
        const hidden = await hiddenKitchenCircles(manager, vendor.id);
        if (!packagePublished(vendor, 'buffet', hidden)) {
          throw new BadRequestException('خدمة البوفيه غير منشورة لهذا المطبخ الآن');
        }
        const buffetPackages = await manager.getRepository(EventOffer).find({
          where: { vendorId: dto.vendorId, isActive: true, serviceType: 'buffet' },
        });
        const publishedBuffet = buffetPackages.filter((offer) => packagePublished(vendor, offer.serviceType, hidden)).length;
        if (vendor.providerCategory === 'home_cooking' && publishedBuffet < 1) {
          throw new BadRequestException('لا توجد باقة بوفيه منشورة لهذا المطبخ');
        }
        if (dto.offerId) {
          const selected = await manager.getRepository(EventOffer).findOne({
            where: { id: dto.offerId, vendorId: dto.vendorId },
          });
          if (selected?.serviceType === 'buffet' && (!selected.isActive || !packagePublished(vendor, selected.serviceType, hidden))) {
            throw new BadRequestException('باقة البوفيه غير منشورة الآن');
          }
        }
      }

      const request = repo.create({
        userId,
        vendorId: dto.vendorId,
        addressId: dto.addressId || null,
        eventType: dto.eventType,
        eventDate: dto.eventDate,
        eventTime: dto.eventTime,
        guestsCount: dto.guestsCount,
        services: dto.services,
        notes: dto.notes?.trim() || null,
        status: 'pending',
        offerId: dto.offerId || null,
        offerTitle,
        offerUnit,
        offerTerms,
        priceMode,
        quotedAmount,
        idempotencyKey: key,
        quoteVersion: 0,
        nextActor: 'vendor',
      });
      const saved = await repo.save(request);
      await this.writeEvent(manager, saved.id, 'customer', userId, 'create', null, 'pending', offerTitle);
      createdNow = true;
      return saved;
      });
      if (createdNow) {
        await this.notifications.notifyVendorBooking(saved.vendorId, saved.id, 'طلب مناسبة جديد', saved.offerTitle || 'حجز مناسبة');
      }
      return saved;
    } catch (error) {
      if (key && this.isUniqueViolation(error)) {
        const existing = await this.privateEventRequestRepository.findOne({ where: { userId, idempotencyKey: key } });
        if (existing) {
          await this.assertSameBookingIntentAfterOffer(existing, dto);
          return existing;
        }
      }
      throw error;
    }
  }

  async findPrivateEventRequestsByUser(userId: string): Promise<PrivateEventRequest[]> {
    const rows = await this.privateEventRequestRepository.find({
      where: { userId },
      relations: ['vendor', 'address'],
      order: { createdAt: 'DESC' },
    });
    await Promise.all(rows.map((row) => this.repairLegacyAcceptedQuote(this.privateEventRequestRepository.manager, row)));
    return rows.map((row) => this.presentBookingTerms(row));
  }

  async findPrivateEventRequestForUser(userId: string, requestId: string) {
    const request = await this.privateEventRequestRepository.findOne({
      where: { id: requestId, userId },
      relations: ['vendor', 'address'],
    });
    if (!request) throw new NotFoundException('الطلب غير موجود');
    await this.repairLegacyAcceptedQuote(this.privateEventRequestRepository.manager, request);
    return {
      ...this.presentBookingTerms(request),
      vendor: request.vendor ? toPublicVendor(request.vendor) : null,
      timeline: await this.timeline(requestId),
    };
  }

  async findPrivateEventRequestsByVendor(vendorId: string): Promise<PrivateEventRequest[]> {
    const rows = await this.privateEventRequestRepository.find({
      where: { vendorId },
      relations: ['user', 'address'],
      order: { createdAt: 'DESC' },
    });
    await Promise.all(rows.map((row) => this.repairLegacyAcceptedQuote(this.privateEventRequestRepository.manager, row)));
    return rows.map((row) => this.presentBookingTerms(row));
  }

  async findPrivateEventRequestForVendor(vendorId: string, requestId: string) {
    const request = await this.privateEventRequestRepository.findOne({
      where: { id: requestId, vendorId },
      relations: ['user', 'address'],
    });
    if (!request) throw new NotFoundException('الطلب غير موجود');
    await this.repairLegacyAcceptedQuote(this.privateEventRequestRepository.manager, request);
    return { ...this.presentBookingTerms(request), timeline: await this.timeline(requestId) };
  }

  private presentBookingTerms<T extends {
    offerTerms?: string | null;
    quotedAmount?: number | string | null;
    offerUnit?: string | null;
    status?: string | null;
    priceMode?: string | null;
    paymentDeclaredAt?: Date | string | null;
  }>(request: T): T & { customerPrompt: string | null } {
    const amount = request.quotedAmount == null || request.quotedAmount === ''
      ? null
      : Number(request.quotedAmount);
    const shown = amount == null
      ? null
      : String(Number.isInteger(amount) ? amount : amount.toFixed(2)).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
    let customerPrompt: string | null = null;
    if (request.status === 'quoted' && shown != null) {
      customerPrompt = `عرض الشيف ${shown} ريال بانتظار موافقتك`;
    } else if (
      shown != null &&
      (request.status === 'payment_pending' ||
        (request.status === 'accepted' && request.priceMode !== 'quote'))
    ) {
      customerPrompt = `المبلغ المعتمد ${shown} ريالًا`;
    }
    const presentedTerms = clarifyBookingOfferTerms(request);
    return { ...request, offerTerms: presentedTerms, customerPrompt };
  }

  async updatePrivateEventRequestStatus(
    vendorId: string,
    requestId: string,
    status: 'accepted' | 'rejected' | 'cancelled',
  ): Promise<PrivateEventRequest> {
    const saved = await this.withLockedRequest({ id: requestId, vendorId }, async (manager, request) => {
      if (request.status !== 'pending') {
        throw new ConflictException('اتُخذ قرار على هذا الطلب مسبقًا');
      }
      const from = request.status;
      request.status = status;
      if (status === 'accepted') {
        const needsQuote = request.priceMode === 'quote' || request.quotedAmount == null;
        request.nextActor = needsQuote ? 'vendor' : 'customer';
        if (needsQuote) request.priceMode = 'quote';
      } else {
        request.nextActor = null;
      }
      const updated = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(
        manager,
        requestId,
        'vendor',
        vendorId,
        status === 'accepted' ? 'accept' : status === 'rejected' ? 'reject' : 'cancel',
        from,
        status,
        status === 'accepted' && request.priceMode === 'priced'
          ? 'قبول الشيف يؤكد استلام الطلب ولا يسجّل دفعًا'
          : null,
      );
      return updated;
    });
    if (status === 'accepted' || status === 'rejected') {
      await this.notifications.notifyCustomerBooking(
        saved.userId,
        saved.id,
        status === 'accepted' ? 'قبل المطبخ طلبك' : 'رُفض طلب المناسبة',
        saved.offerTitle || saved.id,
      );
    }
    return saved;
  }

  async quotePrivateEventRequest(vendorId: string, requestId: string, amount: number) {
    if (!(amount > 0)) throw new BadRequestException('أدخل سعرًا صحيحًا');
    let replayed = false;
    const saved = await this.withLockedRequest({ id: requestId, vendorId }, async (manager, request) => {
      await this.repairLegacyAcceptedQuote(manager, request);
      if (request.priceMode !== 'quote') throw new BadRequestException('هذه الباقة بسعر معلن');
      if (request.status === 'quoted' && Number(request.quotedAmount) === amount) {
        replayed = true;
        return request;
      }
      if (request.status !== 'accepted' && request.status !== 'quoted') {
        throw new BadRequestException('لا يمكن إرسال عرض السعر في هذه الحالة');
      }
      const from = request.status;
      request.quotedAmount = amount;
      request.quoteVersion = Number(request.quoteVersion || 0) + 1;
      request.status = 'quoted';
      request.nextActor = 'customer';
      const updated = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, updated.id, 'vendor', vendorId, 'quote', from, 'quoted', `${amount} · نسخة ${updated.quoteVersion}`);
      return updated;
    });
    if (!replayed) {
      await this.notifications.notifyCustomerBooking(saved.userId, saved.id, 'عرض سعر جديد', String(amount), {
        kind: 'quote',
        quoteVersion: saved.quoteVersion,
        dedupeKey: `quote:${saved.id}:${saved.quoteVersion}`,
      });
    }
    return this.presentBookingTerms(saved);
  }

  async customerAcceptQuote(userId: string, requestId: string, dto: AcceptQuoteDto) {
    return this.withLockedRequest({ id: requestId, userId }, async (manager, request) => {
      if (request.status === 'payment_pending' && !request.paymentDeclaredAt && request.nextActor === 'customer') {
        this.assertQuoteStillCurrent(request, dto);
        return request;
      }
      if (request.status !== 'quoted') throw new BadRequestException('لا يوجد عرض سعر بانتظار الموافقة');
      this.assertQuoteStillCurrent(request, dto);
      request.status = 'payment_pending';
      request.nextActor = 'customer';
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'customer', userId, 'accept_quote', 'quoted', 'payment_pending', `بانتظار إعلان الدفع · ${dto.quotedAmount}`);
      return saved;
    });
  }

  async customerDeclarePayment(userId: string, requestId: string) {
    return this.withLockedRequest({ id: requestId, userId }, async (manager, request) => {
      if (request.paymentDeclaredAt && request.nextActor === 'admin' && request.status === 'payment_pending') {
        return request;
      }
      if (!(Number(request.quotedAmount) > 0)) {
        throw new BadRequestException('لا يمكن إعلان الدفع قبل الاتفاق على مبلغ');
      }
      await this.repairLegacyAcceptedQuote(manager, request);
      const pricedReady = request.priceMode !== 'quote' && request.status === 'accepted' && request.nextActor === 'customer' && Number(request.quotedAmount) > 0;
      const quoteReady = request.priceMode === 'quote' && request.status === 'payment_pending' && request.nextActor === 'customer' && !request.paymentDeclaredAt;
      if (!pricedReady && !quoteReady) {
        throw new BadRequestException('لا يمكن إعلان الدفع في هذه الحالة');
      }
      const from = request.status;
      request.status = 'payment_pending';
      request.paymentDeclaredAt = new Date();
      request.nextActor = 'admin';
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'customer', userId, 'declare_payment', from, 'payment_pending', null);
      return saved;
    });
  }

  async adminVerifyPayment(adminId: string, requestId: string) {
    return this.withLockedRequest({ id: requestId }, async (manager, request) => {
      if (request.status === 'confirmed' && request.paymentVerifiedAt) return request;
      if (request.status !== 'payment_pending') throw new BadRequestException('الطلب ليس بانتظار تأكيد الدفع');
      if (!request.paymentDeclaredAt) throw new BadRequestException('العميل لم يعلن الدفع بعد');
      if (request.nextActor !== 'admin') throw new BadRequestException('تأكيد الدفع ليس على الإدارة الآن');
      request.status = 'confirmed';
      request.paymentVerifiedAt = new Date();
      request.nextActor = 'vendor';
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'admin', adminId, 'verify_payment', 'payment_pending', 'confirmed', null);
      return saved;
    });
  }

  async vendorAdvance(vendorId: string, requestId: string, next: 'ready' | 'handed_over') {
    return this.withLockedRequest({ id: requestId, vendorId }, async (manager, request) => {
      if (request.status === next) return request;
      if (next === 'ready' && request.status !== 'confirmed') {
        throw new BadRequestException('التجهيز يبدأ بعد تأكيد الدفع');
      }
      if (next === 'handed_over' && request.status !== 'ready') {
        throw new BadRequestException('التسليم يتم بعد الجاهزية');
      }
      const from = request.status;
      request.status = next;
      if (next === 'ready') request.readyAt = new Date();
      if (next === 'handed_over') request.handedOverAt = new Date();
      request.nextActor = next === 'handed_over' ? 'customer' : 'vendor';
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'vendor', vendorId, next, from, next, null);
      return saved;
    });
  }

  async customerComplete(userId: string, requestId: string) {
    return this.withLockedRequest({ id: requestId, userId }, async (manager, request) => {
      if (request.status === 'completed') return request;
      if (request.status !== 'handed_over') throw new BadRequestException('الإتمام بعد التسليم');
      request.status = 'completed';
      request.completedAt = new Date();
      request.nextActor = null;
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'customer', userId, 'complete', 'handed_over', 'completed', null);
      return saved;
    });
  }

  async customerCancel(userId: string, requestId: string) {
    return this.withLockedRequest({ id: requestId, userId }, async (manager, request) => {
      if (request.status === 'cancelled') return request;
      if (['rejected', 'cancelled', 'completed', 'handed_over'].includes(request.status)) {
        throw new BadRequestException('لا يمكن إلغاء هذا الطلب');
      }
      const from = request.status;
      request.status = 'cancelled';
      request.nextActor = null;
      const saved = await manager.getRepository(PrivateEventRequest).save(request);
      await this.writeEvent(manager, saved.id, 'customer', userId, 'cancel', from, 'cancelled', null);
      return saved;
    });
  }

  async timeline(requestId: string) {
    return this.bookingEvents.find({ where: { requestId }, order: { createdAt: 'ASC' } });
  }

  private checkedGallery(image?: string | null, gallery?: string[] | null) {
    const photos = [image, ...(gallery || [])].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    if (photos.length > 10) throw new BadRequestException('الحد الأقصى عشر صور للباقة شاملة الغلاف');
    return gallery?.length ? gallery : null;
  }

  private async repairLegacyAcceptedQuote(manager: EntityManager, request: PrivateEventRequest) {
    const legacy =
      request.status === 'accepted' &&
      request.quotedAmount == null &&
      !request.offerId &&
      (request.priceMode == null || request.priceMode === '');
    if (!legacy) return request;
    request.priceMode = 'quote';
    request.nextActor = 'vendor';
    await manager.getRepository(PrivateEventRequest).save(request);
    return request;
  }

  private async requireOfferManager(vendorId: string) {
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المقدم غير موجود');
    if (!canManageEventOffers(vendor)) {
      throw new ForbiddenException('إدارة باقات المناسبات غير متاحة لهذا المطبخ');
    }
    return vendor;
  }

  private async withLockedRequest(
    where: { id: string; userId?: string; vendorId?: string },
    work: (manager: EntityManager, request: PrivateEventRequest) => Promise<PrivateEventRequest>,
  ) {
    return this.privateEventRequestRepository.manager.transaction(async (manager) => {
      const request = await manager.getRepository(PrivateEventRequest).findOne({
        where,
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) throw new NotFoundException('الطلب غير موجود');
      return work(manager, request);
    });
  }

  private consentProvided(dto: CreatePrivateEventRequestDto) {
    return dto.expectedPriceMode != null
      || dto.expectedGuestsCount != null
      || dto.expectedOfferUnit !== undefined
      || dto.expectedQuotedAmount !== undefined;
  }

  private sameAmount(left: number | string | null | undefined, right: number | string | null | undefined) {
    if (left == null || left === '') return right == null || right === '';
    if (right == null || right === '') return false;
    return Number(left) === Number(right);
  }

  private assertCustomerConsent(
    dto: CreatePrivateEventRequestDto,
    current: { priceMode: string | null; quotedAmount: number | null; offerUnit: string | null; guestsCount: number },
  ) {
    const fullConsent = dto.expectedPriceMode != null
      || dto.expectedGuestsCount != null
      || dto.expectedOfferUnit !== undefined;
    if (!fullConsent) {
      // عقد العميل السابق: المبلغ وحده عند السعر المعلن. غياب الموافقة لا يُعامل كعقد مكتمل.
      if (dto.expectedQuotedAmount !== undefined) {
        if (current.priceMode !== 'priced' || !this.sameAmount(dto.expectedQuotedAmount, current.quotedAmount)) {
          throw new ConflictException('تغيّر مبلغ الحجز. راجع المبلغ الجديد ووافق عليه');
        }
      }
      return;
    }
    const guestsMatch = dto.expectedGuestsCount == null || Number(dto.expectedGuestsCount) === Number(current.guestsCount);
    const modeMatch = (dto.expectedPriceMode || null) === (current.priceMode || null);
    const unitMatch = (dto.expectedOfferUnit || null) === (current.offerUnit || null);
    const amountMatch = this.sameAmount(dto.expectedQuotedAmount, current.quotedAmount);
    if (!guestsMatch || !modeMatch || !unitMatch || !amountMatch || Number(dto.guestsCount) !== Number(current.guestsCount)) {
      throw new ConflictException('تغيّرت شروط الحجز. راجع السعر والوحدة وعدد الضيوف ثم وافق من جديد');
    }
  }

  private async assertPublishedEventOffer(
    vendor: Vendor,
    offer: EventOffer,
    manager?: EntityManager,
  ) {
    if (!offer.isActive) throw new BadRequestException('الباقة المختارة موقوفة');
    const circles = manager ? manager.getRepository(KitchenCircle) : this.circleRepository;
    const hidden = await hiddenKitchenCircles(circles.manager, vendor.id);
    if (!packagePublished(vendor, offer.serviceType, hidden)) {
      throw new BadRequestException('الباقة المختارة غير منشورة للعميل الآن');
    }
  }

  private async assertPublishedMenuBooking(
    vendor: Vendor,
    menuOffer: MenuItem | null,
    manager?: EntityManager,
  ) {
    if (!menuOffer || menuOffer.vendorId !== vendor.id) {
      throw new BadRequestException('الباقة المختارة لا تخص هذا المطبخ');
    }
    if (vendor.providerCategory === 'home_cooking' || menuOffer.circleKey === 'buffets') {
      throw new BadRequestException('باقة البوفيه يجب أن تكون من عروض المناسبات المنشورة');
    }
    if (!menuOffer.isAvailable) throw new BadRequestException('الباقة المختارة موقوفة');
    if (menuOffer.profilePromo || menuOffer.promoPending) {
      throw new BadRequestException('الباقة المختارة غير منشورة للعميل الآن');
    }
    const kind = menuOffer.offerKind;
    if (kind && kind !== 'booking') {
      throw new BadRequestException('هذا الصنف ليس خدمة حجز');
    }
    const circles = manager ? manager.getRepository(KitchenCircle) : this.circleRepository;
    const hidden = await hiddenKitchenCircles(circles.manager, vendor.id);
    const classified = sceneClassification(vendor.providerCategory, menuOffer);
    if (!menuOfferPublished(vendor.providerCategory || '', menuOffer, hidden) || classified.offerKind !== 'booking') {
      throw new BadRequestException('الباقة المختارة غير منشورة للعميل الآن');
    }
  }

  private async assertSameBookingIntentAfterOffer(
    existing: PrivateEventRequest,
    dto: CreatePrivateEventRequestDto,
    _manager?: EntityManager,
  ) {
    // نية العميل تُقارن بشروط الإنشاء المحفوظة، لا بسعر الشيف اللاحق ولا بنوع الباقة الحالي.
    const copy: CreatePrivateEventRequestDto = { ...dto, services: [...(dto.services || [])] };
    if (copy.offerId && existing.offerId === copy.offerId) {
      const dtoTypes = new Set(copy.services.map((service) => service.serviceType));
      const stored = existing.services || [];
      const extras = stored.filter((service) => !dtoTypes.has(service.serviceType));
      const dtoFitsStored = copy.services.every((service) =>
        stored.some((row) =>
          row.serviceType === service.serviceType &&
          Number(row.guestsCount) === Number(service.guestsCount) &&
          (row.notes?.trim() || null) === (service.notes?.trim() || null),
        ),
      );
      if (dtoFitsStored && extras.length > 0 && extras.length <= 1) {
        for (const service of extras) {
          copy.services.push({
            serviceType: service.serviceType,
            guestsCount: Number(service.guestsCount) || dto.guestsCount,
            notes: service.notes,
          });
        }
      }
    }
    this.assertSameBookingIntent(existing, copy);
  }

  private assertSameBookingIntent(
    existing: PrivateEventRequest,
    dto: CreatePrivateEventRequestDto,
    _storedTypes?: Set<string>,
  ) {
    const sameVendor = existing.vendorId === dto.vendorId;
    const sameOffer = (existing.offerId || null) === (dto.offerId || null);
    const sameDate = this.normalizeDate(existing.eventDate) === this.normalizeDate(dto.eventDate);
    const sameTime = this.normalizeTime(existing.eventTime) === this.normalizeTime(dto.eventTime);
    const sameGuests = Number(existing.guestsCount) === Number(dto.guestsCount);
    const sameAddress = (existing.addressId || null) === (dto.addressId || null);
    const sameType = existing.eventType === dto.eventType;
    const sameNotes = (existing.notes || null) === (dto.notes?.trim() || null);
    const sameServices = this.normalizeServices(existing.services) === this.normalizeServices(dto.services);
    if (!sameVendor || !sameOffer || !sameDate || !sameTime || !sameGuests || !sameAddress || !sameType || !sameNotes || !sameServices) {
      throw new ConflictException('مفتاح العملية مستخدم لحجز مختلف');
    }
  }

  private normalizeServices(services: CreatePrivateEventRequestDto['services'] | PrivateEventRequest['services']) {
    return JSON.stringify(
      [...(services || [])]
        .map((service) => ({
          serviceType: service.serviceType,
          guestsCount: Number(service.guestsCount),
          notes: service.notes?.trim() || null,
        }))
        .sort((left, right) => left.serviceType.localeCompare(right.serviceType)),
    );
  }

  private applyOfferServices(dto: CreatePrivateEventRequestDto, eventOffer: EventOffer) {
    const requested = [...(dto.services || [])];
    const onlyDefaultBuffet =
      eventOffer.serviceType !== 'buffet' &&
      requested.length === 1 &&
      requested[0]?.serviceType === 'buffet';
    if (onlyDefaultBuffet) {
      requested[0] = {
        serviceType: eventOffer.serviceType,
        guestsCount: dto.guestsCount,
        notes: requested[0]?.notes,
      };
    } else if (!requested.some((service) => service.serviceType === eventOffer.serviceType)) {
      requested.push({
        serviceType: eventOffer.serviceType,
        guestsCount: dto.guestsCount,
      });
    }
    dto.services = requested;
  }

  private assertQuoteStillCurrent(request: PrivateEventRequest, dto: AcceptQuoteDto) {
    if (dto?.quotedAmount == null) {
      throw new BadRequestException('أرسل المبلغ الذي ظهر لك عند الموافقة');
    }
    if (Number(request.quotedAmount) !== Number(dto.quotedAmount)) {
      throw new ConflictException('تغيّر السعر. راجع المبلغ الجديد ووافق عليه');
    }
    if (dto.quoteVersion == null) {
      throw new BadRequestException('أرسل نسخة العرض التي ظهرت لك عند الموافقة');
    }
    if (Number(request.quoteVersion) !== Number(dto.quoteVersion)) {
      throw new ConflictException('تغيّر عرض السعر. راجع النسخة الجديدة ووافق عليها');
    }
  }

  private isUniqueViolation(error: unknown) {
    const code = (error as { code?: string; driverError?: { code?: string } })?.code
      || (error as { driverError?: { code?: string } })?.driverError?.code;
    return code === '23505';
  }

  private normalizeDate(value: string | Date) {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
  }

  private normalizeTime(value: string) {
    return String(value).slice(0, 5);
  }

  private async writeEvent(
    manager: EntityManager,
    requestId: string,
    actorType: string,
    actorId: string | null,
    action: string,
    fromStatus: string | null,
    toStatus: string | null,
    note: string | null,
  ) {
    await manager.getRepository(PrivateEventBookingEvent).save(
      manager.getRepository(PrivateEventBookingEvent).create({
        requestId,
        actorType,
        actorId,
        action,
        fromStatus,
        toStatus,
        note,
      }),
    );
  }
}
