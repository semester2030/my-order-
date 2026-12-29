import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Vendor } from '../vendors/entities/vendor.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { VideoAsset, VideoStatus } from '../menu/entities/video-asset.entity';
import { EventOffer } from '../private-events/entities/event-offer.entity';
import { buffetEligible, packageDisplayPrice, packageHasDeclaredPrice, packageSaleUnit } from '../private-events/event-buffet.policy';
import { KitchenCircle } from './entities/kitchen-circle.entity';
import { KitchenLike } from './entities/kitchen-like.entity';
import { KitchenView } from './entities/kitchen-view.entity';
import { applyPhotoOrder, distinctPhotos, InvalidOfferPhotos, parsePhotoList, storedPhotos, validatePhotoCount } from './offer-photos';
import { VendorsService } from '../vendors/vendors.service';
import {
  CIRCLE_TEMPLATES,
  defaultOfferKind,
  eventOfferCircle,
  isKitchenExperienceEnabled,
  recommendAddon,
  sceneAction,
  sceneClassification,
  toHalalas,
  viewQualifies,
} from './kitchen-experience.policy';
import { hiddenKitchenCircles, menuOfferPublished, packagePublished } from './scene-publication';

@Injectable()
export class KitchenExperienceService {
  constructor(
    @InjectRepository(Vendor) private readonly vendors: Repository<Vendor>,
    @InjectRepository(MenuItem) private readonly menuItems: Repository<MenuItem>,
    @InjectRepository(KitchenCircle) private readonly circles: Repository<KitchenCircle>,
    @InjectRepository(KitchenLike) private readonly likes: Repository<KitchenLike>,
    @InjectRepository(KitchenView) private readonly views: Repository<KitchenView>,
    @InjectRepository(EventOffer) private readonly eventOffers: Repository<EventOffer>,
    private readonly vendorsService: VendorsService,
  ) {}

  resolveEnabled(vendorId: string) {
    return {
      vendorId,
      enabled: isKitchenExperienceEnabled(vendorId),
      environmentFlag: process.env.KITCHEN_EXPERIENCE_ENABLED === 'true',
    };
  }

  async getPublicScene(vendorId: string, userId?: string) {
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المطبخ غير موجود');
    if (!isKitchenExperienceEnabled(vendor.id)) {
      return { enabled: false, vendorId: vendor.id };
    }
    // القراءة العامة تحترم النشر المحفوظ ولا تهيّئ الدوائر ولا تعيد كتابتها.
    await this.ensureSlug(vendor);

    const suspended =
      vendor.registrationStatus !== 'approved' || !vendor.isActive;

    const circles = await this.circles.find({
      where: { vendorId: vendor.id },
      order: { sortOrder: 'ASC' },
    });
    const hidden = await hiddenKitchenCircles(this.circles.manager, vendor.id);
    const items = await this.menuItems.find({
      where: { vendorId: vendor.id },
      relations: ['videoAssets'],
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });

    const visibleCircles: Array<{ key: string; nameAr: string; sortOrder: number; offers: any[] }> = [];
    const circleSort = new Map(circles.map((circle) => [circle.key, circle.sortOrder]));
    const templates = CIRCLE_TEMPLATES[vendor.providerCategory || ''] || [];
    for (const template of templates) {
      if (hidden.has(template.key)) continue;
      const circle = circles.find((row) => row.key === template.key);
      const offers = items
        .filter((item) => menuOfferPublished(vendor.providerCategory || '', item, hidden))
        .filter((item) => sceneClassification(vendor.providerCategory, item).circleKey === template.key)
        .filter((item) => item.circleKey !== 'buffets')
        .map((item) => this.presentOffer(item, vendor));
      if (offers.length === 0) continue;
      visibleCircles.push({
        key: template.key,
        nameAr: circle?.nameAr || template.nameAr,
        sortOrder: circle?.sortOrder ?? circleSort.get(template.key) ?? 36,
        offers,
      });
    }
    const eventOffers = await this.publicEventOffers(vendor);
    const buffetOffers = eventOffers.filter((offer) => offer.circleKey === 'buffets');
    const buffetCircle = circles.find((circle) => circle.key === 'buffets');
    if (buffetOffers.length && !hidden.has('buffets')) {
      const existing = visibleCircles.find((circle) => circle.key === 'buffets');
      if (existing) existing.offers = this.mergeOffersBySort(existing.offers, buffetOffers);
      else {
        visibleCircles.push({
          key: 'buffets',
          nameAr: buffetCircle?.nameAr || (vendor.providerCategory === 'private_events' ? 'البوفيهات' : 'بوفيه'),
          sortOrder: buffetCircle?.sortOrder ?? circleSort.get('buffets') ?? 35,
          offers: buffetOffers,
        });
      }
      if (vendor.providerCategory === 'home_cooking') {
        let services = visibleCircles.find((circle) => circle.key === 'services');
        const servicesCircle = circles.find((circle) => circle.key === 'services');
        if (hidden.has('services')) {
          // دائرة الخدمات مخفية صراحة: لا تُعاد باقات البوفيه عبرها.
        } else if (!services) {
          services = {
            key: 'services',
            nameAr: servicesCircle?.nameAr || 'خدمات',
            sortOrder: servicesCircle?.sortOrder ?? 40,
            offers: [],
          };
          visibleCircles.push(services);
        }
        if (services) services.offers = this.mergeOffersBySort(services.offers, buffetOffers);
      }
    }
    if (vendor.providerCategory === 'private_events') {
      for (const circleKey of ['hospitality', 'event_extras']) {
        const grouped = eventOffers.filter((offer) => offer.circleKey === circleKey);
        if (!grouped.length) continue;
        const existing = visibleCircles.find((circle) => circle.key === circleKey);
        const published = circles.find((circle) => circle.key === circleKey);
        if (hidden.has(circleKey)) continue;
        if (existing) {
          existing.offers = this.mergeOffersBySort(existing.offers, grouped);
        } else {
          const template = (CIRCLE_TEMPLATES.private_events || []).find((circle) => circle.key === circleKey);
          visibleCircles.push({
            key: circleKey,
            nameAr: published?.nameAr || template?.nameAr || circleKey,
            sortOrder: published?.sortOrder ?? circleSort.get(circleKey) ?? 36,
            offers: grouped,
          });
        }
      }
    }
    for (const circle of visibleCircles) {
      circle.offers = this.mergeOffersBySort([], circle.offers);
    }
    visibleCircles.sort((a, b) => a.sortOrder - b.sortOrder);

    const promo = items.find((item) => item.profilePromo && (item.image || (item.videoAssets || []).some((asset) => asset.status === VideoStatus.READY)));
    const likes = await this.likes.count({
      where: { vendorId: vendor.id, targetType: 'kitchen', targetId: vendor.id },
    });
    const views = await this.views.count({
      where: { vendorId: vendor.id, targetType: 'kitchen', targetId: vendor.id },
    });
    let liked = false;
    if (userId) {
      liked = !!(await this.likes.findOne({
        where: { userId, targetType: 'kitchen', targetId: vendor.id },
      }));
    }

    return {
      enabled: true,
      vendorId: vendor.id,
      slug: vendor.kitchenSlug,
      name: vendor.tradeName || vendor.name,
      providerCategory: vendor.providerCategory,
      rating: vendor.rating,
      ratingCount: vendor.ratingCount,
      avatar: this.publicMediaUrl(vendor.logo),
      likes,
      views,
      liked,
      suspended,
      acceptingOrders: vendor.isAcceptingOrders && !suspended,
      promo: promo ? this.presentOffer(promo, vendor) : null,
      circles: suspended ? [] : visibleCircles,
      sharePath: `/k/${vendor.kitchenSlug || vendor.id}`,
      shareUrl: this.absoluteShareUrl(vendor.kitchenSlug || vendor.id),
    };
  }

  absoluteShareUrl(slug: string) {
    const origin = String(
      process.env.PUBLIC_KITCHEN_ORIGIN ||
        process.env.PUBLIC_WEB_ORIGIN ||
        '',
    ).replace(/\/$/, '');
    const path = `/k/${slug}`;
    if (!origin) return path;
    return `${origin}${path}`;
  }

  async getVendorWorkspace(userId: string) {
    const vendorId = await this.vendorsService.getVendorIdByUserId(userId);
    if (!vendorId) throw new NotFoundException('ملف المطبخ غير موجود');
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('ملف المطبخ غير موجود');
    await this.ensureCircles(vendor);
    const circles = await this.circles.find({
      where: { vendorId },
      order: { sortOrder: 'ASC' },
    });
    const hidden = await hiddenKitchenCircles(this.circles.manager, vendorId);
    const items = await this.menuItems.find({
      where: { vendorId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const packages = await this.eventOffers.find({
      where: { vendorId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const publishedBuffetCount = packages.filter((offer) =>
      offer.isActive && offer.serviceType === 'buffet' && packagePublished(vendor, 'buffet', hidden),
    ).length;
    const access = await this.vendorsService.kitchenAccess(userId);
    return {
      enabled: isKitchenExperienceEnabled(vendorId),
      canEdit: access.canEdit,
      vendorId,
      providerCategory: vendor.providerCategory,
      slug: vendor.kitchenSlug,
      registrationStatus: vendor.registrationStatus,
      rejectionReason: vendor.rejectionReason,
      publishedBuffetCount,
      buffetVisible: packagePublished(vendor, 'buffet', hidden) && publishedBuffetCount > 0,
      circles: circles.map((circle) => ({
        key: circle.key,
        nameAr: circle.nameAr,
        sortOrder: circle.sortOrder,
        published: circle.published,
      })),
      offers: items.map((item) => ({
        id: item.id,
        name: item.name,
        offerKind: item.offerKind,
        saleUnit: item.saleUnit,
        circleKey: item.circleKey,
        priceHalalas: toHalalas(item.price),
        isAvailable: item.isAvailable,
        ingredients: item.ingredients,
        profilePromo: item.profilePromo,
        sortOrder: item.sortOrder,
        ...this.publicPhotos(item),
      })),
      eventOffers: packages.map((offer) => ({
        id: offer.id,
        title: offer.title,
        serviceType: offer.serviceType,
        circleKey: eventOfferCircle(offer.serviceType),
        isActive: offer.isActive,
        published: offer.isActive && packagePublished(vendor, offer.serviceType, hidden),
        saleUnit: packageSaleUnit(offer),
        priceHalalas: toHalalas(packageDisplayPrice(offer)),
        sortOrder: offer.sortOrder,
      })),
    };
  }

  async saveOffer(
    userId: string,
    input: {
      id?: string;
      name: string;
      description?: string;
      offerKind?: 'sale' | 'booking' | 'showcase';
      saleUnit?: string;
      circleKey: string;
      price?: number | null;
      ingredients?: string;
      isAvailable?: boolean;
      profilePromo?: boolean;
      image?: string | null;
      galleryImages?: string[];
      category?: string;
    },
  ) {
    const vendorId = await this.vendorsService.assertKitchenEditor(userId);
    if (!isKitchenExperienceEnabled(vendorId)) {
      throw new ForbiddenException('تجربة المشهد غير مفعّلة لهذا المطبخ');
    }
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor || vendor.registrationStatus !== 'approved') {
      throw new ForbiddenException('لا يمكن نشر عرض قبل اعتماد المطبخ');
    }
    if (input.category !== undefined && input.category !== vendor.providerCategory) {
      throw new ForbiddenException('فئة العرض لا تطابق الفئة المصرّح بها لهذا الطلب');
    }
    await this.ensureCircles(vendor);
    const circle = await this.circles.findOne({
      where: { vendorId, key: input.circleKey },
    });
    // الدائرة المخفية تبقى قابلة للإدارة. الغياب فقط يعني فئة غير معيّنة.
    if (!circle) throw new BadRequestException('فئة العرض غير معروفة لهذا المطبخ');
    const offerKind = input.offerKind || defaultOfferKind(input.circleKey);
    if (offerKind === 'sale' && (input.price === null || input.price === undefined)) {
      throw new BadRequestException('العرض القابل للبيع يحتاج سعرًا ووحدة');
    }
    if ((offerKind === 'sale' || offerKind === 'booking') && !input.saleUnit && !input.id) {
      throw new BadRequestException('حدد وحدة العرض');
    }

    return this.menuItems.manager.transaction(async (manager) => {
      const menu = manager.getRepository(MenuItem);
      let item: MenuItem | null = null;
      if (input.id) {
        item = await menu.findOne({
          where: { id: input.id, vendorId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!item) throw new NotFoundException('العرض غير موجود');
        item.videoAssets = await manager.getRepository(VideoAsset).find({ where: { menuItemId: item.id } });
      } else {
        item = menu.create({ vendorId, name: input.name });
      }
      item.name = input.name;
      item.description = input.description ?? item.description;
      // التصنيف يُكتب فقط عندما يرسله المحرر صراحة، أو عند إنشاء صف جديد.
      if (!input.id || input.offerKind) item.offerKind = offerKind;
      if (!input.id || input.saleUnit !== undefined) {
        item.saleUnit = input.saleUnit ?? item.saleUnit ?? ((offerKind === 'sale' || offerKind === 'booking') ? 'حصة' : null);
      }
      if (!input.id || input.circleKey) item.circleKey = input.circleKey;
      if (input.offerKind === 'showcase') {
        // لا يُمحى سعر محفوظ لصنف لم يكن مصنّفًا عملًا، حتى لو أرسل عميل قديم تصنيفًا مستنتجًا.
        if (!input.id || item.offerKind === 'showcase' || item.price == null) item.price = null;
      } else if (input.price !== undefined && input.price !== null) item.price = input.price;
      else if (!input.id) item.price = null;
      if (!input.id && (item.sortOrder == null || item.sortOrder === 0)) {
        const last = await menu.find({ where: { vendorId, circleKey: input.circleKey }, order: { sortOrder: 'DESC' }, take: 1 });
        item.sortOrder = (last[0]?.sortOrder ?? 0) + 1;
      }
      item.ingredients = input.ingredients ?? null;
      item.isAvailable = input.isAvailable ?? item.isAvailable ?? true;
      if (input.image !== undefined || input.galleryImages !== undefined) {
        if (input.image != null && typeof input.image !== 'string') {
          throw new BadRequestException('غلاف الطبق غير صالح');
        }
        if (input.galleryImages != null && (!Array.isArray(input.galleryImages) ||
            input.galleryImages.some((entry) => typeof entry !== 'string'))) {
          throw new BadRequestException('قائمة صور الطبق غير صالحة');
        }
        const current = storedPhotos(item, this.publicMediaUrl);
        const cover = input.image === null ? null : input.image?.trim() || current[0];
        const photos = distinctPhotos([cover, ...(input.galleryImages ?? current.slice(1))], this.publicMediaUrl);
        this.setPhotos(item, this.checkPhotos(() => validatePhotoCount(photos)));
      }
      if (input.profilePromo === true) {
        const ready = Boolean(item.image) || (item.videoAssets || []).some((asset) => asset.status === VideoStatus.READY);
        if (ready) {
          await menu.update({ vendorId, profilePromo: true }, { profilePromo: false, promoPending: false });
          item.profilePromo = true;
          item.promoPending = false;
        } else {
          item.promoPending = true;
        }
      } else if (input.profilePromo === false || !input.id) {
        item.profilePromo = false;
        item.promoPending = false;
      }
      return menu.save(item);
    });
  }

  async reorderCircles(userId: string, keys: string[]) {
    const vendorId = await this.requireEnabledVendor(userId);
    for (let i = 0; i < keys.length; i += 1) {
      await this.circles.update({ vendorId, key: keys[i] }, { sortOrder: i });
    }
    return this.getVendorWorkspace(userId);
  }

  async reorderOffers(userId: string, ids: string[]) {
    const vendorId = await this.requireEnabledVendor(userId);
    for (let i = 0; i < ids.length; i += 1) {
      await this.menuItems.update({ vendorId, id: ids[i] }, { sortOrder: i });
    }
    return this.getVendorWorkspace(userId);
  }

  async reorderEventOffers(userId: string, ids: string[]) {
    const vendorId = await this.requireEnabledVendor(userId);
    for (let i = 0; i < ids.length; i += 1) {
      await this.eventOffers.update({ vendorId, id: ids[i] }, { sortOrder: i });
    }
    return this.getVendorWorkspace(userId);
  }

  async setCirclePublished(userId: string, key: string, published: boolean) {
    const vendorId = await this.requireEnabledVendor(userId);
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('ملف المطبخ غير موجود');
    await this.ensureCircles(vendor);
    const circle = await this.circles.findOne({ where: { vendorId, key } });
    if (!circle) throw new NotFoundException('الدائرة غير موجودة');
    circle.published = published;
    await this.circles.save(circle);
    return this.getVendorWorkspace(userId);
  }

  async setEventOfferActive(userId: string, offerId: string, isActive: boolean) {
    const vendorId = await this.requireEnabledVendor(userId);
    const offer = await this.eventOffers.findOne({ where: { id: offerId, vendorId } });
    if (!offer) throw new NotFoundException('الباقة غير موجودة');
    offer.isActive = isActive;
    await this.eventOffers.save(offer);
    return this.getVendorWorkspace(userId);
  }

  async toggleLike(
    userId: string,
    vendorId: string,
    targetType: 'kitchen' | 'offer' | 'clip',
    targetId: string,
  ) {
    if (!isKitchenExperienceEnabled(vendorId)) {
      throw new ForbiddenException('التفاعل متاح فقط لمطبخ التجربة');
    }
    const existing = await this.likes.findOne({
      where: { userId, targetType, targetId },
    });
    if (existing) {
      await this.likes.remove(existing);
    } else {
      await this.likes.save(
        this.likes.create({ userId, vendorId, targetType, targetId }),
      );
    }
    const likes = await this.likes.count({ where: { targetType, targetId } });
    return { liked: !existing, likes };
  }

  async recordView(input: {
    eventId: string;
    vendorId: string;
    targetType: 'kitchen' | 'offer' | 'clip';
    targetId: string;
    playedMs: number;
    visible: boolean;
    preload?: boolean;
    background?: boolean;
    userId?: string;
  }) {
    if (!isKitchenExperienceEnabled(input.vendorId)) {
      return { recorded: false, reason: 'disabled' };
    }
    if (
      !viewQualifies({
        playedMs: input.playedMs,
        visible: input.visible,
        preload: !!input.preload,
        background: !!input.background,
      })
    ) {
      return { recorded: false, reason: 'not_qualified' };
    }
    const existing = await this.views.findOne({ where: { eventId: input.eventId } });
    if (existing) return { recorded: false, reason: 'duplicate_event' };
    await this.views.save(
      this.views.create({
        eventId: input.eventId,
        vendorId: input.vendorId,
        targetType: input.targetType,
        targetId: input.targetId,
        userId: input.userId ?? null,
      }),
    );
    const views = await this.views.count({
      where: { targetType: input.targetType, targetId: input.targetId },
    });
    return { recorded: true, views };
  }

  async recommend(vendorId: string, cartItemIds: string[]) {
    if (!isKitchenExperienceEnabled(vendorId)) return { suggestion: null };
    const items = await this.menuItems.find({
      where: { vendorId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const suggestion = recommendAddon(cartItemIds, items);
    return {
      suggestion: suggestion
        ? {
            id: suggestion.id,
            name: suggestion.name,
            priceHalalas: toHalalas(suggestion.price),
            saleUnit: suggestion.saleUnit,
            circleKey: suggestion.circleKey,
            image: this.publicPhotos(suggestion).image,
            isAvailable: suggestion.isAvailable,
          }
        : null,
    };
  }

  async adminSnapshot(vendorId: string) {
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor) throw new NotFoundException('المطبخ غير موجود');
    const offers = await this.menuItems.find({ where: { vendorId } });
    const packages = await this.eventOffers.find({ where: { vendorId }, order: { createdAt: 'ASC' } });
    const hidden = await hiddenKitchenCircles(this.circles.manager, vendor.id);
    const publishedBuffetCount = packages.filter((offer) =>
      offer.isActive && offer.serviceType === 'buffet' && packagePublished(vendor, 'buffet', hidden),
    ).length;
    return {
      vendorId,
      enabled: isKitchenExperienceEnabled(vendorId),
      providerCategory: vendor.providerCategory,
      registrationStatus: vendor.registrationStatus,
      rejectionReason: vendor.rejectionReason,
      slug: vendor.kitchenSlug,
      offers: offers.map((item) => ({
        id: item.id,
        name: item.name,
        offerKind: item.offerKind,
        circleKey: item.circleKey,
        saleUnit: item.saleUnit,
        priceHalalas: toHalalas(item.price),
        isAvailable: item.isAvailable,
      })),
      buffet: {
        offersEventBuffet: vendor.offersEventBuffet === true,
        adminSuspended: vendor.eventBuffetAdminSuspended === true,
        adminReason: vendor.eventBuffetAdminReason,
        adminActorId: vendor.eventBuffetAdminActorId,
        adminActorName: vendor.eventBuffetAdminActorName,
        adminDecidedAt: vendor.eventBuffetAdminAt,
        eligible: buffetEligible(vendor),
        publishedBuffetCount,
        visible: packagePublished(vendor, 'buffet', hidden) && publishedBuffetCount > 0,
        packages: packages.map((offer) => ({
          id: offer.id,
          title: offer.title,
          serviceType: offer.serviceType,
          isActive: offer.isActive,
          pricePerPerson: offer.pricePerPerson,
          priceTotal: offer.priceTotal,
          minGuests: offer.minGuests,
        })),
      },
    };
  }

  async findBySlug(slug: string) {
    const bySlug = await this.vendors.findOne({ where: { kitchenSlug: slug } });
    if (bySlug) return bySlug;
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(slug)) return null;
    return this.vendors.findOne({ where: { id: slug } });
  }

  private mergeOffersBySort(current: any[], incoming: any[]) {
    const known = new Set(current.map((offer) => offer.id));
    return [...current, ...incoming.filter((offer) => !known.has(offer.id))].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );
  }

  private isPublicOffer(item: MenuItem) {
    return !item.profilePromo && !!item.circleKey && item.isAvailable === true;
  }

  private async publicEventOffers(vendor: Vendor) {
    const hidden = await hiddenKitchenCircles(this.circles.manager, vendor.id);
    const offers = await this.eventOffers.find({
      where: { vendorId: vendor.id, isActive: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const visible = offers.filter((offer) => packagePublished(vendor, offer.serviceType, hidden));
    return visible.map((offer) => {
      const priced = packageHasDeclaredPrice(offer);
      const photos = this.publicOfferPhotos(offer);
      const hasMedia = Boolean(photos.image || photos.galleryImages.length || offer.clipPlaybackUrl);
      return {
        id: offer.id,
        name: offer.title || 'بوفيه مناسبات',
        description: offer.description,
        ingredients: offer.description,
        image: photos.image,
        galleryImages: photos.galleryImages,
        mediaMissing: !hasMedia,
        mediaLabel: hasMedia ? null : 'لا توجد صور لهذه الباقة',
        priceHalalas: toHalalas(packageDisplayPrice(offer)),
        saleUnit: packageSaleUnit(offer),
        offerKind: 'booking',
        circleKey: eventOfferCircle(offer.serviceType),
        serviceType: offer.serviceType,
        sortOrder: offer.sortOrder ?? 0,
        isAvailable: offer.isActive,
        action: priced ? 'book' : 'request_quote',
        actionLabel: priced ? 'احجز' : 'اطلب عرض سعر',
        bookingTarget: 'private_event',
        eventOfferId: offer.id,
        minGuests: offer.minGuests,
        maxGuests: offer.maxGuests,
        priceMode: priced ? 'priced' : 'quote',
        clip: offer.clipPlaybackUrl
          ? {
              id: offer.id,
              playbackUrl: this.publicMediaUrl(offer.clipPlaybackUrl),
              thumbnailUrl: this.publicMediaUrl(offer.clipThumbnailUrl || photos.image),
              duration: null,
              status: 'ready',
            }
          : null,
        clipFailed: false,
      };
    });
  }

  private publicOfferPhotos(offer: { image?: string | null; galleryImages?: string[] | null }) {
    const urls = [offer.image, ...(offer.galleryImages || [])]
      .map((value) => this.publicMediaUrl(value))
      .filter((value): value is string => Boolean(value));
    const unique = [...new Set(urls)];
    return { image: unique[0] || null, galleryImages: unique.slice(1) };
  }

  private presentOffer(item: MenuItem, vendor: Vendor) {
    const video = (item.videoAssets || []).find(
      (asset) => asset.status === VideoStatus.READY && asset.isPrimary,
    ) || (item.videoAssets || []).find((asset) => asset.status === VideoStatus.READY);
    const action = sceneAction({
      vendorId: vendor.id,
      providerCategory: vendor.providerCategory,
      offerKind: item.offerKind,
      price: item.price,
      isAvailable: item.isAvailable,
    });
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      ingredients: item.ingredients,
      ...this.publicPhotos(item),
      priceHalalas: toHalalas(item.price),
      saleUnit: item.saleUnit,
      offerKind: item.offerKind,
      circleKey: item.circleKey,
      sortOrder: item.sortOrder ?? 0,
      isAvailable: item.isAvailable,
      action: action.action,
      actionLabel: action.label,
      bookingTarget: item.offerKind === 'booking' && (vendor.providerCategory === 'private_events' || item.circleKey === 'buffets')
        ? 'private_event'
        : item.offerKind === 'booking'
          ? 'chef'
          : null,
      clip: video
        ? {
            id: video.id,
            playbackUrl: this.publicMediaUrl(video.playbackUrl),
            thumbnailUrl: this.publicMediaUrl(video.thumbnailUrl),
            duration: video.duration,
            status: video.status,
          }
        : null,
      clipFailed: (item.videoAssets || []).some(
        (asset) => asset.status === VideoStatus.FAILED,
      ),
    };
  }

  private async ensureCircles(vendor: Vendor) {
    const template = CIRCLE_TEMPLATES[vendor.providerCategory || ''] || CIRCLE_TEMPLATES.home_cooking;
    const existing = await this.circles.find({ where: { vendorId: vendor.id } });
    const known = new Set(existing.map((circle) => circle.key));
    const missing = template.filter((circle) => !known.has(circle.key));
    if (existing.length === 0) {
      await this.circles.save(
        template.map((circle, index) =>
          this.circles.create({
            vendorId: vendor.id,
            key: circle.key,
            nameAr: circle.nameAr,
            sortOrder: index,
            published: true,
          }),
        ),
      );
      return;
    }
    const allowed = new Map(template.map((circle) => [circle.key, circle.nameAr]));
    for (const circle of existing) {
      const expected = allowed.get(circle.key);
      // دائرة خارج القالب، ومنها بوفيه المنزل المنشور صراحة، تبقى بحالة نشرها المحفوظة.
      if (!expected) continue;
      // إخفاء الدائرة قرار نشر قائم. إعادة التسمية لا تعيد نشر دائرة مخفية.
      if (circle.nameAr !== expected) {
        circle.nameAr = expected;
        await this.circles.save(circle);
      }
    }
    if (missing.length === 0) return;
    await this.circles.save(
      missing.map((circle, index) =>
        this.circles.create({
          vendorId: vendor.id,
          key: circle.key,
          nameAr: circle.nameAr,
          sortOrder: existing.length + index,
          published: true,
        }),
      ),
    );
  }

  private publicPhotos(item: MenuItem) {
    const [cover, ...rest] = storedPhotos(item, this.publicMediaUrl);
    return { image: this.publicMediaUrl(cover), galleryImages: rest.map(this.publicMediaUrl) };
  }

  private setPhotos(item: MenuItem, photos: string[]) {
    item.image = photos[0] ?? null;
    item.galleryImages = photos.slice(1);
  }

  private checkPhotos<T>(validate: () => T): T {
    try {
      return validate();
    } catch (error) {
      if (error instanceof InvalidOfferPhotos) throw new BadRequestException(error.message);
      throw error;
    }
  }

  publicMediaUrl = (raw?: string | null) => {
    if (!raw?.trim()) return null;
    const value = raw.trim();
    const origin = String(
      process.env.PUBLIC_KITCHEN_ORIGIN ||
        process.env.PUBLIC_APP_ORIGIN ||
        `http://127.0.0.1:${process.env.PORT || 3001}`,
    ).replace(/\/$/, '');
    if (value.startsWith('http://') || value.startsWith('https://')) {
      try {
        const parsed = new URL(value);
        if (parsed.pathname.startsWith('/uploads/')) return `${origin}${parsed.pathname}`;
      } catch {
        return value;
      }
      return value;
    }
    if (value.startsWith('/')) return `${origin}${value}`;
    return `${origin}/uploads/${value}`;
  };

  async attachOfferMedia(
    userId: string,
    offerId: string,
    files: { image?: { filename: string }[]; gallery?: { filename: string }[]; clip?: { filename: string }[] },
    body: { photoOrder?: string; expectedPhotos?: string; clearClip?: string } = {},
  ) {
    const vendorId = await this.requireEnabledVendor(userId);
    return this.menuItems.manager.transaction(async (manager) => {
      const menu = manager.getRepository(MenuItem);
      const videos = manager.getRepository(VideoAsset);
      const item = await menu.findOne({
        where: { id: offerId, vendorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!item) {
        return this.writeEventOfferMedia(manager, vendorId, offerId, files, body);
      }

      const current = storedPhotos(item, this.publicMediaUrl);
      const gallery = (files.gallery || []).map((file) => `/uploads/${file.filename}`);
      const coverFile = files.image?.[0]?.filename;
      if (body.expectedPhotos !== undefined) {
        const expected = this.checkPhotos(() => parsePhotoList(body.expectedPhotos));
        if (expected.length !== current.length ||
            current.some((path, index) => this.publicMediaUrl(path) !== expected[index])) {
          throw new ConflictException('تغيّر معرض الطبق. حدّث البيانات ثم أعد المحاولة');
        }
      }
      if (body.photoOrder !== undefined) {
        if (coverFile) throw new BadRequestException('أرسل الغلاف مع ملفات المعرض عند تحديد ترتيب الصور');
        const photos = this.checkPhotos(() =>
          applyPhotoOrder(parsePhotoList(body.photoOrder), current, gallery, this.publicMediaUrl),
        );
        this.setPhotos(item, photos);
        await menu.save(item);
      } else if (coverFile || gallery.length) {
        const cover = coverFile ? `/uploads/${coverFile}` : current[0];
        const photos = distinctPhotos([cover, ...gallery], this.publicMediaUrl);
        this.setPhotos(item, this.checkPhotos(() => validatePhotoCount(photos)));
        await menu.save(item);
      }

      const clip = files.clip?.[0]?.filename;
      if (clip) {
        const clips = await videos.find({ where: { menuItemId: item.id } });
        const video = clips.find((entry) => entry.isPrimary) || clips[0] || videos.create({
          menuItemId: item.id,
          cloudflareAssetId: `local-${item.id}-${Date.now()}`,
        });
        video.playbackUrl = this.publicMediaUrl(`/uploads/${clip}`);
        video.thumbnailUrl = this.publicMediaUrl(item.image);
        video.status = VideoStatus.READY;
        video.isPrimary = true;
        video.duration = video.duration || 0;
        await videos.save(video);
      }
      const refreshed = await menu.findOneOrFail({ where: { id: offerId, vendorId }, relations: ['videoAssets'] });
      const mediaReady = Boolean(refreshed.image) || (refreshed.videoAssets || []).some((asset) => asset.status === VideoStatus.READY);
      if (refreshed.promoPending && mediaReady) {
        await menu.update({ vendorId, profilePromo: true }, { profilePromo: false });
        refreshed.profilePromo = true;
        refreshed.promoPending = false;
        await menu.save(refreshed);
      }
      const vendor = await manager.findOneByOrFail(Vendor, { id: vendorId });
      const fresh = await menu.findOneOrFail({ where: { id: offerId, vendorId }, relations: ['videoAssets'] });
      return this.presentOffer(fresh, vendor);
    });
  }

  async attachEventOfferMedia(
    userId: string,
    offerId: string,
    files: { image?: { filename: string }[]; gallery?: { filename: string }[]; clip?: { filename: string }[] },
    body: { photoOrder?: string; expectedPhotos?: string; clearClip?: string } = {},
  ) {
    const vendorId = await this.requireEnabledVendor(userId);
    return this.menuItems.manager.transaction((manager) =>
      this.writeEventOfferMedia(manager, vendorId, offerId, files, body),
    );
  }

  private async writeEventOfferMedia(
    manager: EntityManager,
    vendorId: string,
    offerId: string,
    files: { image?: { filename: string }[]; gallery?: { filename: string }[]; clip?: { filename: string }[] },
    body: { photoOrder?: string; expectedPhotos?: string; clearClip?: string },
  ) {
    const offers = manager.getRepository(EventOffer);
    const offer = await offers.findOne({
      where: { id: offerId, vendorId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!offer) throw new NotFoundException('الباقة غير موجودة أو لا تخص هذا المطبخ');
    const current = storedPhotos(offer, this.publicMediaUrl);
    const gallery = (files.gallery || []).map((file) => `/uploads/${file.filename}`);
    const coverFile = files.image?.[0]?.filename;
    const normalizeList = (value?: string) => {
      const parsed = parsePhotoList(value);
      return parsed.map((entry) => (entry.startsWith('upload:') ? entry : this.publicMediaUrl(entry) || entry));
    };
    if (body.expectedPhotos !== undefined) {
      const expected = this.checkPhotos(() => normalizeList(body.expectedPhotos));
      if (expected.length !== current.length ||
          current.some((path, index) => (this.publicMediaUrl(path) || path) !== expected[index])) {
        throw new ConflictException('تغيّر معرض الباقة. حدّث البيانات ثم أعد المحاولة');
      }
    }
    if (body.photoOrder !== undefined) {
      if (coverFile) throw new BadRequestException('أرسل الغلاف مع ملفات المعرض عند تحديد ترتيب الصور');
      const photos = this.checkPhotos(() =>
        applyPhotoOrder(normalizeList(body.photoOrder), current, gallery, this.publicMediaUrl),
      );
      offer.image = photos[0] ?? null;
      offer.galleryImages = photos.slice(1);
    } else if (coverFile || gallery.length) {
      const cover = coverFile ? `/uploads/${coverFile}` : current[0];
      const photos = distinctPhotos([cover, ...gallery], this.publicMediaUrl);
      this.checkPhotos(() => validatePhotoCount(photos));
      offer.image = photos[0] ?? null;
      offer.galleryImages = photos.slice(1);
    }
    const clip = files.clip?.[0]?.filename;
    if (clip) {
      offer.clipPlaybackUrl = `/uploads/${clip}`;
      offer.clipThumbnailUrl = offer.image;
    } else if (body.clearClip === '1' || body.clearClip === 'true') {
      offer.clipPlaybackUrl = null;
      offer.clipThumbnailUrl = null;
    }
    if (!offer.image && !(offer.galleryImages && offer.galleryImages.length)) {
      offer.image = null;
      offer.galleryImages = null;
    }
    await offers.save(offer);
    const photos = this.publicOfferPhotos(offer);
    return {
      id: offer.id,
      image: photos.image,
      galleryImages: photos.galleryImages,
      clipPlaybackUrl: this.publicMediaUrl(offer.clipPlaybackUrl),
      clipThumbnailUrl: this.publicMediaUrl(offer.clipThumbnailUrl),
    };
  }

  private async ensureSlug(vendor: Vendor) {
    if (vendor.kitchenSlug) return;
    vendor.kitchenSlug = `kitchen-${vendor.id.slice(0, 8)}`;
    await this.vendors.save(vendor);
  }

  async setOfferAvailability(userId: string, offerId: string, isAvailable: boolean) {
    const vendorId = await this.requireEnabledVendor(userId);
    const vendor = await this.vendors.findOne({ where: { id: vendorId } });
    if (!vendor || vendor.registrationStatus !== 'approved') {
      throw new ForbiddenException('لا يمكن تعديل عرض قبل اعتماد المطبخ');
    }
    return this.menuItems.manager.transaction(async (manager) => {
      const menu = manager.getRepository(MenuItem);
      const item = await menu.findOne({
        where: { id: offerId, vendorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!item) throw new NotFoundException('العرض غير موجود');
      item.isAvailable = isAvailable === true;
      const saved = await menu.save(item);
      return {
        id: saved.id,
        isAvailable: saved.isAvailable,
        priceHalalas: toHalalas(saved.price),
        saleUnit: saved.saleUnit,
        offerKind: saved.offerKind,
        circleKey: saved.circleKey,
      };
    });
  }

  private async requireEnabledVendor(userId: string) {
    const vendorId = await this.vendorsService.assertKitchenEditor(userId);
    if (!isKitchenExperienceEnabled(vendorId)) {
      throw new ForbiddenException('تجربة المشهد غير مفعّلة لهذا المطبخ');
    }
    return vendorId;
  }
}
