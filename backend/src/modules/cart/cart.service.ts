import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError, Repository } from 'typeorm';
import { Cart } from './entities/cart.entity';
import { CartItem } from './entities/cart-item.entity';
import { CartAddIntent } from './entities/cart-add-intent.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { Vendor } from '../vendors/entities/vendor.entity';
import { AddToCartDto } from './dto/add-to-cart.dto';
import { AcceptCartChangesDto } from './dto/accept-cart-changes.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';
import { createHash } from 'crypto';
import { isKitchenExperienceEnabled, saleEligible, supportsKitchenScene } from '../kitchen-experience/kitchen-experience.policy';
import { hiddenKitchenCircles, menuOfferPublished } from '../kitchen-experience/scene-publication';
import { VendorStatus } from '../vendors/enums/vendor-status.enum';
import { lineHalalas, moneyFromHalalas, priceHalalas, sameHalalas } from './cart-money';

@Injectable()
export class CartService {
  private readonly BASE_DELIVERY_FEE = 10;

  constructor(
    @InjectRepository(Cart)
    private readonly cartRepository: Repository<Cart>,
    @InjectRepository(CartItem)
    private readonly cartItemRepository: Repository<CartItem>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectRepository(Vendor)
    private readonly vendorRepository: Repository<Vendor>,
    @InjectRepository(CartAddIntent)
    private readonly cartAddIntentRepository: Repository<CartAddIntent>,
    private readonly dataSource: DataSource,
  ) {}

  private isUniqueViolation(error: unknown) {
    return (
      error instanceof QueryFailedError &&
      String((error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code) === '23505'
    );
  }

  private async getOrCreateCart(userId: string): Promise<Cart> {
    let cart = await this.cartRepository.findOne({
      where: { userId },
      relations: ['items', 'items.menuItem', 'items.menuItem.vendor', 'vendor'],
    });

    if (!cart) {
      try {
        cart = this.cartRepository.create({
          userId,
          subtotal: 0,
          deliveryFee: 0,
          total: 0,
        });
        cart = await this.cartRepository.save(cart);
      } catch (error) {
        if (!this.isUniqueViolation(error)) throw error;
      }
      cart = await this.cartRepository.findOne({
        where: { userId },
        relations: ['items', 'items.menuItem', 'items.menuItem.vendor', 'vendor'],
      });
    }

    return cart!;
  }

  async cartHiddenCircles(cart: Cart, manager: EntityManager = this.dataSource.manager) {
    const category = cart.items?.[0]?.menuItem?.vendor?.providerCategory;
    const vendorId = cart.vendorId || cart.items?.[0]?.menuItem?.vendorId;
    return vendorId && supportsKitchenScene(category ?? null) && isKitchenExperienceEnabled(vendorId)
      ? hiddenKitchenCircles(manager, vendorId)
      : new Set<string>();
  }

  lineAvailable(item: MenuItem | null | undefined, hidden: Set<string>) {
    if (!item?.isAvailable) return false;
    if (!isKitchenExperienceEnabled(item.vendorId)) return true;
    const category = item.vendor?.providerCategory || '';
    return menuOfferPublished(category, item, hidden);
  }

  private presentItem(item: CartItem, hidden: Set<string>) {
    const live = item.menuItem;
    const livePrice = live?.price == null ? null : moneyFromHalalas(priceHalalas(live.price) ?? 0);
    const savedPrice = moneyFromHalalas(priceHalalas(item.price) ?? 0);
    const available = this.lineAvailable(live, hidden);
    const priceChanged = livePrice == null || !sameHalalas(item.price, live.price);
    const unitChanged = (item.saleUnit || null) !== (live?.saleUnit || null);
    const eligible = live
      ? saleEligible({
          vendorId: live.vendorId,
          providerCategory: live.vendor?.providerCategory ?? null,
          offerKind: live.offerKind,
          price: live.price,
          isAvailable: live.isAvailable,
        })
      : false;
    return {
      id: item.id,
      menuItem: {
        id: live?.id,
        name: live?.name,
        image: live?.image,
        price: livePrice,
        saleUnit: live?.saleUnit ?? null,
        isAvailable: available,
      },
      quantity: item.quantity,
      price: savedPrice,
      saleUnit: item.saleUnit,
      livePrice,
      liveSaleUnit: live?.saleUnit ?? null,
      available: available && eligible,
      priceChanged,
      unitChanged,
      needsReview: !available || !eligible || priceChanged || unitChanged,
      subtotal: moneyFromHalalas(lineHalalas(item.price, item.quantity)),
    };
  }

  private presentCart(cart: Cart, hidden: Set<string> = new Set()) {
    if (!cart.items || cart.items.length === 0) {
      return {
        id: cart.id,
        vendor: null,
        items: [],
        subtotal: 0,
        deliveryFee: 0,
        total: 0,
        needsReview: false,
        reviewSubtotal: 0,
        reviewTotal: 0,
        reviewFingerprint: this.reviewFingerprint(cart, hidden),
      };
    }

    const items = cart.items.map((item) => this.presentItem(item, hidden));
    const reviewHalalas = cart.items.reduce((sum, item) => {
      const live = item.menuItem;
      if (!this.lineAvailable(live, hidden) || live?.price == null) return sum;
      return sum + lineHalalas(live.price, item.quantity);
    }, 0);
    const delivery = cart.vendorId ? this.BASE_DELIVERY_FEE : 0;
    return {
      id: cart.id,
      vendor: cart.vendor
        ? {
            id: cart.vendor.id,
            name: cart.vendor.name,
            logo: cart.vendor.logo,
          }
        : null,
      items,
      subtotal: moneyFromHalalas(
        cart.items.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0),
      ),
      deliveryFee: delivery,
      total: moneyFromHalalas(
        cart.items.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0) +
          delivery * 100,
      ),
      needsReview: items.some((item) => item.needsReview),
      reviewSubtotal: moneyFromHalalas(reviewHalalas),
      reviewTotal: moneyFromHalalas(reviewHalalas + delivery * 100),
      reviewFingerprint: this.reviewFingerprint(cart, hidden),
    };
  }

  async presentCartView(cart: Cart) {
    return this.presentCart(cart, await this.cartHiddenCircles(cart));
  }

  assertDisplayedCheckout(
    cart: Cart,
    dto: {
      cartId?: string;
      reviewFingerprint?: string;
      items?: Array<{
        id: string;
        quantity: number;
        livePrice?: number | string | null;
        liveSaleUnit?: string | null;
      }>;
      reviewDeliveryFee?: number;
      reviewTotal?: number;
    },
    hidden: Set<string> = new Set(),
  ) {
    if (
      !dto.reviewFingerprint ||
      !Array.isArray(dto.items) ||
      dto.reviewDeliveryFee == null ||
      dto.reviewTotal == null
    ) {
      throw new BadRequestException('أرسل نسخة السلة التي شاهدها العميل قبل التأكيد');
    }
    const latest = this.presentCart(cart, hidden);
    const conflict = (message: string) => {
      throw new ConflictException({ message, cart: latest });
    };
    if (dto.cartId && dto.cartId !== cart.id) {
      conflict('تغيّرت السلة المعروضة. راجع الأصناف والكميات ثم أكّد من جديد');
    }
    if (latest.reviewFingerprint !== dto.reviewFingerprint) {
      conflict(
        'تغيّرت السلة بعد ما شاهدها العميل. راجع الأصناف والكميات والوحدات والأسعار والرسوم ثم أكّد من جديد',
      );
    }
    const reviewed = new Map((dto.items || []).map((item) => [item.id, item]));
    if (
      reviewed.size !== (latest.items || []).length ||
      priceHalalas(dto.reviewDeliveryFee) !== priceHalalas(latest.deliveryFee) ||
      priceHalalas(dto.reviewTotal) !== priceHalalas(latest.reviewTotal)
    ) {
      conflict(
        'تغيّرت السلة بعد ما شاهدها العميل. راجع الأصناف والكميات والوحدات والأسعار والرسوم ثم أكّد من جديد',
      );
    }
    for (const item of latest.items || []) {
      const seen = reviewed.get(item.id);
      if (
        !seen ||
        seen.quantity !== item.quantity ||
        (seen.liveSaleUnit || null) !== (item.liveSaleUnit || null) ||
        (seen.livePrice == null ? null : priceHalalas(seen.livePrice)) !==
          (item.livePrice == null ? null : priceHalalas(item.livePrice))
      ) {
        conflict(
          'تغيّر محتوى السلة مع ثبات الإجمالي أو دونه. راجع الأصناف والكميات والوحدات ثم أكّد من جديد',
        );
      }
    }
    return latest;
  }

  reviewFingerprint(cart: Cart, hidden: Set<string> = new Set()): string {
    const rows = [...(cart.items || [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((item) => ({
        id: item.id,
        quantity: item.quantity,
        savedPrice: priceHalalas(item.price),
        livePrice: item.menuItem?.price == null ? null : priceHalalas(item.menuItem.price),
        savedUnit: item.saleUnit || null,
        liveUnit: item.menuItem?.saleUnit || null,
        available: this.lineAvailable(item.menuItem, hidden),
      }));
    const delivery = cart.vendorId ? this.BASE_DELIVERY_FEE : 0;
    const reviewHalalas = (cart.items || []).reduce((sum, item) => {
      const live = item.menuItem;
      if (!live?.isAvailable || live.price == null) return sum;
      return sum + lineHalalas(live.price, item.quantity);
    }, 0);
    return createHash('sha256')
      .update(
        JSON.stringify({
          items: rows,
          deliveryFeeHalalas: delivery * 100,
          reviewTotalHalalas: reviewHalalas + delivery * 100,
        }),
      )
      .digest('hex');
  }

  private async calculateCartTotals(cart: Cart): Promise<Cart> {
    const items = cart.items || [];
    const subtotalHalalas = items.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0);
    cart.subtotal = moneyFromHalalas(subtotalHalalas);
    cart.deliveryFee = cart.vendorId ? this.BASE_DELIVERY_FEE : 0;
    cart.total = moneyFromHalalas(subtotalHalalas + cart.deliveryFee * 100);
    return this.cartRepository.save(cart);
  }

  async getCart(userId: string) {
    const cart = await this.getOrCreateCart(userId);
    return this.presentCart(cart, await this.cartHiddenCircles(cart));
  }

  private async loadPresentedCart(userId: string) {
    const cart = await this.getOrCreateCart(userId);
    return { entity: cart, view: this.presentCart(cart, await this.cartHiddenCircles(cart)) };
  }

  private optionsHash(dto: AddToCartDto) {
    return dto.optionsHash?.trim() || null;
  }

  private intentMatches(intent: CartAddIntent, dto: AddToCartDto) {
    return (
      intent.menuItemId === dto.menuItemId &&
      intent.quantity === dto.quantity &&
      intent.operation === 'cart.add' &&
      (intent.optionsHash || null) === this.optionsHash(dto)
    );
  }

  private async lockCart(manager: EntityManager, userId: string): Promise<Cart> {
    let cart = await manager.findOne(Cart, {
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!cart) {
      try {
        cart = await manager.save(
          manager.create(Cart, {
            userId,
            subtotal: 0,
            deliveryFee: 0,
            total: 0,
          }),
        );
      } catch (error) {
        if (!this.isUniqueViolation(error)) throw error;
        cart = await manager.findOne(Cart, {
          where: { userId },
          lock: { mode: 'pessimistic_write' },
        });
      }
    }
    cart!.items = await manager.find(CartItem, {
      where: { cartId: cart!.id },
      relations: ['menuItem', 'menuItem.vendor'],
    });
    return cart!;
  }

  private assertVendorAccepting(vendor: Vendor | null | undefined) {
    if (!vendor || vendor.registrationStatus !== VendorStatus.APPROVED || vendor.isActive !== true) {
      throw new BadRequestException('هذا المطبخ لا يستقبل طلبات الآن');
    }
    if (vendor.isAcceptingOrders === false) {
      throw new BadRequestException('المطبخ أوقف استقبال الطلبات مؤقتًا');
    }
  }

  async addToCart(userId: string, dto: AddToCartDto) {
    const { menuItemId, quantity, idempotencyKey } = dto;

    if (idempotencyKey) {
      const replay = await this.cartAddIntentRepository.findOne({
        where: { userId, idempotencyKey },
      });
      if (replay) {
        if (!this.intentMatches(replay, dto)) {
          throw new ConflictException(
            'مفتاح إعادة المحاولة مرتبط بصنف أو كمية مختلفة',
          );
        }
        return {
          message: 'Item added to cart successfully',
          cart: await this.getCart(userId),
          replayed: true,
        };
      }
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        if (idempotencyKey) {
          await manager.insert(CartAddIntent, {
            userId,
            idempotencyKey,
            menuItemId,
            quantity,
            operation: 'cart.add',
            optionsHash: this.optionsHash(dto),
          });
        }

        const menuItem = await manager.findOne(MenuItem, {
          where: { id: menuItemId },
          relations: ['vendor'],
        });

        if (!menuItem) {
          throw new NotFoundException('Menu item not found');
        }

        this.assertVendorAccepting(menuItem.vendor);

        if (!menuItem.isAvailable) {
          throw new BadRequestException('Menu item is not available');
        }

        const hidden = await this.cartHiddenCircles(
          { vendorId: menuItem.vendorId, items: [{ menuItem }] } as Cart,
          manager,
        );
        if (!this.lineAvailable(menuItem, hidden)) {
          throw new BadRequestException('هذا الصنف لم يعد متاحًا');
        }

        const eligible = saleEligible({
          vendorId: menuItem.vendorId,
          providerCategory: menuItem.vendor?.providerCategory ?? null,
          offerKind: menuItem.offerKind,
          price: menuItem.price,
          isAvailable: menuItem.isAvailable,
        });
        if (!eligible) {
          if (menuItem.vendor?.providerCategory === 'home_cooking') {
            throw new BadRequestException(
              'أطباق الطبخ المنزلي للعرض والطلب عبر «احجز الطبخ المنزلي» وليست للسلة',
            );
          }
          throw new BadRequestException(
            'لا يمكن إضافة هذا الصنف للسلة دون سعر معروض أو لأنه غير مخصص للبيع',
          );
        }
        if (menuItem.price === null || menuItem.price === undefined) {
          throw new BadRequestException(
            'لا يمكن إضافة هذا الصنف للسلة دون سعر معروض',
          );
        }

        const cart = await this.lockCart(manager, userId);
        const hasItems = cart.items && cart.items.length > 0;
        if (!hasItems && cart.vendorId) {
          cart.vendorId = null;
        }

        if (cart.vendorId && cart.vendorId !== menuItem.vendorId) {
          throw new ConflictException(
            'Cannot add items from different vendors. Please clear your cart first.',
          );
        }

        if (!cart.vendorId) {
          cart.vendorId = menuItem.vendorId;
        }

        const existingItem = await manager.findOne(CartItem, {
          where: {
            cartId: cart.id,
            menuItemId: menuItem.id,
          },
        });

        if (existingItem) {
          existingItem.quantity += quantity;
          await manager.save(existingItem);
        } else {
          await manager.save(
            manager.create(CartItem, {
              cartId: cart.id,
              menuItemId: menuItem.id,
              quantity,
              price: menuItem.price,
              saleUnit: menuItem.saleUnit,
            }),
          );
        }

        const items = await manager.find(CartItem, { where: { cartId: cart.id } });
        const subtotalHalalas = items.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0);
        cart.items = items;
        cart.subtotal = moneyFromHalalas(subtotalHalalas);
        cart.deliveryFee = cart.vendorId ? this.BASE_DELIVERY_FEE : 0;
        cart.total = moneyFromHalalas(subtotalHalalas + cart.deliveryFee * 100);
        await manager.save(cart);
      });
    } catch (error) {
      if (idempotencyKey && this.isUniqueViolation(error)) {
        const replay = await this.cartAddIntentRepository.findOne({
          where: { userId, idempotencyKey },
        });
        if (replay && this.intentMatches(replay, dto)) {
          return {
            message: 'Item added to cart successfully',
            cart: await this.getCart(userId),
            replayed: true,
          };
        }
        throw new ConflictException(
          'مفتاح إعادة المحاولة مرتبط بصنف أو كمية مختلفة',
        );
      }
      throw error;
    }

    return {
      message: 'Item added to cart successfully',
      cart: await this.getCart(userId),
      replayed: false,
    };
  }

  async acceptCartChanges(userId: string, dto: AcceptCartChangesDto) {
    const loaded = await this.loadPresentedCart(userId);
    const latest = loaded.view;
    if (latest.reviewFingerprint !== dto.reviewFingerprint) {
      throw new ConflictException({
        message: 'تغيّرت السلة أثناء المراجعة. راجع السعر والوحدة والكمية ثم وافق من جديد',
        cart: latest,
      });
    }
    const reviewed = new Map((dto.items || []).map((item) => [item.id, item]));
    const seenFee = dto.reviewDeliveryFee == null ? null : priceHalalas(dto.reviewDeliveryFee);
    const seenTotal = dto.reviewTotal == null ? null : priceHalalas(dto.reviewTotal);
    if (
      seenFee !== priceHalalas(latest.deliveryFee) ||
      seenTotal !== priceHalalas(latest.reviewTotal)
    ) {
      throw new ConflictException({
        message: 'تغيّرت السلة أثناء المراجعة. راجع السعر والوحدة والكمية والرسوم والإجمالي ثم وافق من جديد',
        cart: latest,
      });
    }
    for (const item of latest.items || []) {
      const seen = reviewed.get(item.id);
      if (
        !seen ||
        seen.quantity !== item.quantity ||
        (seen.liveSaleUnit || null) !== (item.liveSaleUnit || null) ||
        (seen.livePrice == null ? null : priceHalalas(seen.livePrice)) !==
          (item.livePrice == null ? null : priceHalalas(item.livePrice))
      ) {
        throw new ConflictException({
          message: 'تغيّرت السلة أثناء المراجعة. راجع السعر والوحدة والكمية ثم وافق من جديد',
          cart: latest,
        });
      }
    }

    await this.dataSource.transaction(async (manager) => {
      const cart = await this.lockCart(manager, userId);
      const items = await manager.find(CartItem, {
        where: { cartId: cart.id },
        relations: ['menuItem', 'menuItem.vendor'],
      });
      cart.items = items;
      const hidden = await this.cartHiddenCircles(cart, manager);
      if (this.reviewFingerprint(cart, hidden) !== dto.reviewFingerprint) {
        throw new ConflictException(
          'تغيّرت السلة أثناء المراجعة. راجع السعر والوحدة والكمية ثم وافق من جديد',
        );
      }
      for (const item of items) {
        const live = item.menuItem;
        if (!this.lineAvailable(live, hidden)) continue;
        const eligible = saleEligible({
          vendorId: live.vendorId,
          providerCategory: live.vendor?.providerCategory ?? null,
          offerKind: live.offerKind,
          price: live.price,
          isAvailable: live.isAvailable,
        });
        if (!eligible || live.price == null) continue;
        item.price = live.price;
        item.saleUnit = live.saleUnit;
        await manager.save(item);
      }
      const refreshed = await manager.find(CartItem, { where: { cartId: cart.id } });
      const subtotalHalalas = refreshed.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0);
      cart.items = refreshed;
      cart.subtotal = moneyFromHalalas(subtotalHalalas);
      cart.deliveryFee = cart.vendorId ? this.BASE_DELIVERY_FEE : 0;
      cart.total = moneyFromHalalas(subtotalHalalas + cart.deliveryFee * 100);
      await manager.save(cart);
    });
    return {
      message: 'تم تثبيت السعر والوحدة الحاليين',
      cart: await this.getCart(userId),
    };
  }

  async updateCartItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    const { quantity } = dto;

    const cartItem = await this.cartItemRepository.findOne({
      where: { id: itemId },
      relations: ['cart'],
    });

    if (!cartItem) {
      throw new NotFoundException('Cart item not found');
    }

    if (cartItem.cart.userId !== userId) {
      throw new BadRequestException('Cart item does not belong to user');
    }

    cartItem.quantity = quantity;
    await this.cartItemRepository.save(cartItem);

    const cart = await this.cartRepository.findOne({
      where: { id: cartItem.cartId },
      relations: ['items'],
    });

    await this.calculateCartTotals(cart!);

    return {
      message: 'Cart item updated successfully',
      cart: await this.getCart(userId),
    };
  }

  async removeCartItem(userId: string, itemId: string) {
    const cartItem = await this.cartItemRepository.findOne({
      where: { id: itemId },
      relations: ['cart'],
    });

    if (!cartItem) {
      throw new NotFoundException('Cart item not found');
    }

    if (cartItem.cart.userId !== userId) {
      throw new BadRequestException('Cart item does not belong to user');
    }

    await this.cartItemRepository.remove(cartItem);

    const cart = await this.cartRepository.findOne({
      where: { id: cartItem.cartId },
      relations: ['items'],
    });

    await this.calculateCartTotals(cart!);

    if (!cart!.items || cart!.items.length === 0) {
      cart!.vendorId = null;
      await this.cartRepository.save(cart!);
    }

    return {
      message: 'Item removed from cart successfully',
      cart: await this.getCart(userId),
    };
  }

  async clearCart(userId: string) {
    await this.dataSource.transaction(async (manager) => {
      const cart = await this.lockCart(manager, userId);
      await manager.delete(CartItem, { cartId: cart.id });
      cart.items = [];
      cart.vendorId = null;
      cart.subtotal = 0;
      cart.deliveryFee = 0;
      cart.total = 0;
      await manager.save(cart);
    });

    return {
      message: 'Cart cleared successfully',
      cart: await this.getCart(userId),
    };
  }
}
