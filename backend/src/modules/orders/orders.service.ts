import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError, Repository } from 'typeorm';
import { Order, OrderStatus } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { OrderCheckoutIntent } from './entities/order-checkout-intent.entity';
import { Cart } from '../cart/entities/cart.entity';
import { CartItem } from '../cart/entities/cart-item.entity';
import { Address } from '../addresses/entities/address.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { saleEligible } from '../kitchen-experience/kitchen-experience.policy';
import { lineHalalas, moneyFromHalalas, priceHalalas, sameHalalas } from '../cart/cart-money';
import { VendorStatus } from '../vendors/enums/vendor-status.enum';
import { CartService } from '../cart/cart.service';
import { createHash } from 'crypto';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly orderItemRepository: Repository<OrderItem>,
    @InjectRepository(Cart)
    private readonly cartRepository: Repository<Cart>,
    @InjectRepository(CartItem)
    private readonly cartItemRepository: Repository<CartItem>,
    @InjectRepository(Address)
    private readonly addressRepository: Repository<Address>,
    @InjectRepository(OrderCheckoutIntent)
    private readonly checkoutIntentRepository: Repository<OrderCheckoutIntent>,
    private readonly dataSource: DataSource,
    private readonly cartService: CartService,
  ) {}

  /**
   * Generate unique order number
   */
  private async generateOrderNumber(manager?: EntityManager): Promise<string> {
    const year = new Date().getFullYear();
    const startOfYear = new Date(`${year}-01-01`);
    const endOfYear = new Date(`${year + 1}-01-01`);
    const repo = manager ? manager.getRepository(Order) : this.orderRepository;

    const count = await repo
      .createQueryBuilder('order')
      .where('order.createdAt >= :start', { start: startOfYear })
      .andWhere('order.createdAt < :end', { end: endOfYear })
      .getCount();

    const orderNumber = `ORD-${year}-${String(count + 1).padStart(6, '0')}`;
    return orderNumber;
  }

  checkoutPayloadCanonical(dto: CreateOrderDto) {
    return JSON.stringify({
      addressId: dto.addressId,
      orderType: dto.orderType ?? 'ready_now',
      requestedReadyAt: dto.requestedReadyAt ?? null,
      notes: dto.notes?.trim() || null,
    });
  }

  checkoutPayloadCanonicalBound(dto: CreateOrderDto) {
    return JSON.stringify({
      addressId: dto.addressId,
      orderType: dto.orderType ?? 'ready_now',
      requestedReadyAt: dto.requestedReadyAt ?? null,
      notes: dto.notes?.trim() || null,
      cartId: dto.cartId ?? null,
      reviewFingerprint: dto.reviewFingerprint ?? null,
    });
  }

  checkoutPayloadHash(dto: CreateOrderDto) {
    const raw = dto.reviewFingerprint
      ? this.checkoutPayloadCanonicalBound(dto)
      : this.checkoutPayloadCanonical(dto);
    return createHash('sha256').update(raw).digest('hex');
  }

  payloadMatches(stored: string | null | undefined, dto: CreateOrderDto) {
    if (!stored) return true;
    if (stored === this.checkoutPayloadHash(dto)) return true;
    const legacyHash = createHash('sha256').update(this.checkoutPayloadCanonical(dto)).digest('hex');
    if (stored === legacyHash) return true;
    if (stored.startsWith('{')) {
      return (
        stored === this.checkoutPayloadCanonical(dto) ||
        stored === this.checkoutPayloadCanonicalBound(dto)
      );
    }
    return false;
  }

  async findCheckoutIntent(userId: string, idempotencyKey: string) {
    const intent = await this.checkoutIntentRepository.findOne({
      where: { userId, idempotencyKey },
    });
    if (!intent) {
      throw new NotFoundException('لا توجد محاولة تأكيد بهذا المفتاح');
    }
    if (!intent.orderId) {
      throw new ConflictException('تأكيد سابق ما زال قيد الحفظ. أعد المحاولة بنفس المفتاح');
    }
    return this.getOrderDetails(intent.orderId, userId);
  }

  /**
   * Calculate estimated delivery time (simple: 30-45 minutes)
   */
  private calculateETA(): Date {
    const eta = new Date();
    eta.setMinutes(eta.getMinutes() + 30 + Math.floor(Math.random() * 15)); // 30-45 minutes
    return eta;
  }

  /**
   * Create order from cart
   */
  async createOrder(userId: string, dto: CreateOrderDto) {
    const { addressId, requestedReadyAt, orderType, idempotencyKey } = dto;

    const payloadHash = this.checkoutPayloadHash(dto);
    if (idempotencyKey) {
      const replay = await this.checkoutIntentRepository.findOne({
        where: { userId, idempotencyKey },
      });
      if (replay?.orderId) {
        if (!this.payloadMatches(replay.payloadHash, dto)) {
          throw new ConflictException('مفتاح التأكيد مرتبط بمحتوى طلب مختلف');
        }
        return this.getOrderDetails(replay.orderId, userId);
      }
    }

    let savedOrderId: string | null = null;
    try {
      savedOrderId = await this.dataSource.transaction(async (manager) => {
        if (idempotencyKey) {
          const existing = await manager.findOne(OrderCheckoutIntent, {
            where: { userId, idempotencyKey },
            lock: { mode: 'pessimistic_write' },
          });
          if (existing?.orderId) {
            if (!this.payloadMatches(existing.payloadHash, dto)) {
              throw new ConflictException('مفتاح التأكيد مرتبط بمحتوى طلب مختلف');
            }
            return existing.orderId;
          }
          if (existing) {
            throw new ConflictException('تأكيد سابق ما زال قيد الحفظ. أعد المحاولة بنفس المفتاح');
          }
          await manager.insert(OrderCheckoutIntent, {
            userId,
            idempotencyKey,
            orderId: null,
            payloadHash,
          });
        }

        const cart = await manager.findOne(Cart, {
          where: { userId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!cart) {
          throw new BadRequestException('Cart is empty');
        }
        cart.items = await manager.find(CartItem, {
          where: { cartId: cart.id },
          relations: ['menuItem', 'menuItem.vendor'],
        });

        if (!cart.items || cart.items.length === 0) {
          throw new BadRequestException('Cart is empty');
        }

        const hidden = await this.cartService.cartHiddenCircles(cart, manager);
        this.cartService.assertDisplayedCheckout(cart, dto, hidden);

        if (!cart.vendorId) {
          throw new BadRequestException('Cart has no vendor');
        }

        const vendor = cart.items[0]?.menuItem?.vendor;
        if (
          !vendor ||
          vendor.registrationStatus !== VendorStatus.APPROVED ||
          vendor.isActive !== true
        ) {
          throw new BadRequestException('هذا المطبخ لا يستقبل طلبات الآن');
        }
        if (vendor.isAcceptingOrders === false) {
          throw new BadRequestException('المطبخ أوقف استقبال الطلبات مؤقتًا');
        }

        const address = await manager.findOne(Address, {
          where: { id: addressId, userId },
        });

        if (!address) {
          throw new NotFoundException(
            'Address not found or does not belong to user',
          );
        }

        if (!address.isActive) {
          throw new BadRequestException('Address is not active');
        }

        for (const cartItem of cart.items) {
          const live = cartItem.menuItem;
          if (!live || !this.cartService.lineAvailable(live, hidden)) {
            throw new BadRequestException('أحد الأصناف لم يعد متاحًا');
          }
          const eligible = saleEligible({
            vendorId: live.vendorId,
            providerCategory: live.vendor?.providerCategory ?? null,
            offerKind: live.offerKind,
            price: live.price,
            isAvailable: live.isAvailable,
          });
          if (!eligible) {
            throw new BadRequestException('أحد الأصناف لم يعد للبيع');
          }
          if (!sameHalalas(cartItem.price, live.price)) {
            throw new BadRequestException(
              'تغيّر سعر أحد الأصناف. راجع السلة قبل التأكيد',
            );
          }
          if ((cartItem.saleUnit || null) !== (live.saleUnit || null)) {
            throw new BadRequestException(
              'تغيّرت وحدة بيع أحد الأصناف. راجع السلة قبل التأكيد',
            );
          }
        }

        const expectedDelivery = cart.vendorId ? 10 : 0;
        if (Number(cart.deliveryFee) !== expectedDelivery) {
          throw new BadRequestException(
            'تغيّرت رسوم التوصيل. راجع السلة قبل التأكيد',
          );
        }
        const acceptedHalalas =
          cart.items.reduce((sum, item) => sum + lineHalalas(item.price, item.quantity), 0) +
          expectedDelivery * 100;
        if (priceHalalas(cart.total) !== acceptedHalalas) {
          throw new BadRequestException(
            'تغيّر إجمالي السلة. راجع السلة قبل التأكيد',
          );
        }

        let requestedReadyAtDate: Date | null = null;
        if (orderType === 'scheduled' && requestedReadyAt) {
          requestedReadyAtDate = new Date(requestedReadyAt);
          if (isNaN(requestedReadyAtDate.getTime())) {
            throw new BadRequestException('Invalid requestedReadyAt format');
          }
          if (requestedReadyAtDate <= new Date()) {
            throw new BadRequestException('Requested time must be in the future');
          }
        } else if (orderType === 'scheduled' && !requestedReadyAt) {
          throw new BadRequestException(
            'requestedReadyAt is required for scheduled orders',
          );
        }

        const subtotalHalalas = cart.items.reduce(
          (sum, item) => sum + lineHalalas(item.price, item.quantity),
          0,
        );
        const deliveryHalalas = cart.vendorId ? 1000 : 0;
        const orderNumber = await this.generateOrderNumber(manager);
        const order = manager.create(Order, {
          userId,
          vendorId: cart.vendorId,
          addressId: address.id,
          orderNumber,
          status: OrderStatus.PENDING,
          subtotal: moneyFromHalalas(subtotalHalalas),
          deliveryFee: moneyFromHalalas(deliveryHalalas),
          total: moneyFromHalalas(subtotalHalalas + deliveryHalalas),
          estimatedDeliveryTime: this.calculateETA(),
          requestedReadyAt: requestedReadyAtDate ?? null,
          orderType: orderType ?? 'ready_now',
        });
        const savedOrder = await manager.save(order);

        await manager.save(
          cart.items.map((cartItem) =>
            manager.create(OrderItem, {
              orderId: savedOrder.id,
              menuItemId: cartItem.menuItemId,
              quantity: cartItem.quantity,
              price: cartItem.price,
              saleUnit: cartItem.saleUnit,
            }),
          ),
        );

        await manager.delete(CartItem, { cartId: cart.id });
        cart.items = [];
        cart.vendorId = null;
        cart.subtotal = 0;
        cart.deliveryFee = 0;
        cart.total = 0;
        await manager.save(cart);

        if (idempotencyKey) {
          await manager.update(
            OrderCheckoutIntent,
            { userId, idempotencyKey },
            { orderId: savedOrder.id, payloadHash },
          );
        }

        return savedOrder.id;
      });
    } catch (error) {
      if (
        idempotencyKey &&
        error instanceof QueryFailedError &&
        String((error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code) === '23505'
      ) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const replay = await this.checkoutIntentRepository.findOne({
            where: { userId, idempotencyKey },
          });
          if (replay?.orderId) {
            if (!this.payloadMatches(replay.payloadHash, dto)) {
              throw new ConflictException('مفتاح التأكيد مرتبط بمحتوى طلب مختلف');
            }
            return this.getOrderDetails(replay.orderId, userId);
          }
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
      }
      throw error;
    }

    return this.getOrderDetails(savedOrderId, userId);
  }

  /**
   * Get user orders
   */
  async getOrders(userId: string) {
    const orders = await this.orderRepository.find({
      where: { userId },
      relations: ['items', 'items.menuItem', 'vendor', 'address'],
      order: { createdAt: 'DESC' },
    });

    return orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      vendor: {
        id: order.vendor.id,
        name: order.vendor.name,
        logo: order.vendor.logo,
      },
      items: order.items.map((item) => ({
        id: item.id,
        menuItem: {
          id: item.menuItem.id,
          name: item.menuItem.name,
          image: item.menuItem.image,
        },
        quantity: item.quantity,
        price: parseFloat(item.price.toString()),
        saleUnit: item.saleUnit,
      })),
      subtotal: parseFloat(order.subtotal.toString()),
      deliveryFee: parseFloat(order.deliveryFee.toString()),
      total: parseFloat(order.total.toString()),
      estimatedDeliveryTime: order.estimatedDeliveryTime,
      requestedReadyAt: order.requestedReadyAt ?? undefined,
      orderType: order.orderType ?? undefined,
      createdAt: order.createdAt,
    }));
  }

  /**
   * Get order details
   */
  async getOrderDetails(orderId: string, userId: string) {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: ['items', 'items.menuItem', 'vendor', 'address', 'driver'],
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Verify order belongs to user
    if (order.userId !== userId) {
      throw new ForbiddenException('Order does not belong to user');
    }

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      vendor: {
        id: order.vendor.id,
        name: order.vendor.name,
        logo: order.vendor.logo,
        phoneNumber: order.vendor.phoneNumber,
      },
      address: {
        id: order.address.id,
        label: order.address.label,
        streetAddress: order.address.streetAddress,
        building: order.address.building,
        floor: order.address.floor,
        apartment: order.address.apartment,
        city: order.address.city,
        district: order.address.district,
      },
      items: order.items.map((item) => ({
        id: item.id,
        menuItem: {
          id: item.menuItem.id,
          name: item.menuItem.name,
          description: item.menuItem.description,
          image: item.menuItem.image,
        },
        quantity: item.quantity,
        price: parseFloat(item.price.toString()),
        saleUnit: item.saleUnit,
        subtotal: moneyFromHalalas(lineHalalas(item.price, item.quantity)),
      })),
      subtotal: parseFloat(order.subtotal.toString()),
      deliveryFee: parseFloat(order.deliveryFee.toString()),
      total: parseFloat(order.total.toString()),
      estimatedDeliveryTime: order.estimatedDeliveryTime,
      requestedReadyAt: order.requestedReadyAt ?? undefined,
      orderType: order.orderType ?? undefined,
      deliveredAt: order.deliveredAt,
      driverId: order.driverId,
      driverPhone: order.driver?.phoneNumber ?? null,
      driverName: order.driver?.fullName ?? null,
      driverLatitude: order.driverLatitude,
      driverLongitude: order.driverLongitude,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  /**
   * Cancel order
   */
  async cancelOrder(orderId: string, userId: string) {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Verify order belongs to user
    if (order.userId !== userId) {
      throw new ForbiddenException('Order does not belong to user');
    }

    // Only allow cancellation for pending or confirmed orders
    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.CONFIRMED
    ) {
      throw new BadRequestException(
        `Cannot cancel order with status: ${order.status}`,
      );
    }

    order.status = OrderStatus.CANCELLED;
    await this.orderRepository.save(order);

    return {
      message: 'Order cancelled successfully',
      order: await this.getOrderDetails(orderId, userId),
    };
  }
}
