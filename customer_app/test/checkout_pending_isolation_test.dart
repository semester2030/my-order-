import 'dart:convert';

import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/errors/network_exceptions.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/storage/local_storage.dart';
import 'package:customer_app/modules/addresses/domain/entities/address.dart';
import 'package:customer_app/modules/addresses/domain/repositories/addresses_repo.dart';
import 'package:customer_app/modules/cart/checkout_cart_snapshot.dart';
import 'package:customer_app/modules/cart/domain/entities/cart.dart';
import 'package:customer_app/modules/cart/domain/entities/cart_item.dart';
import 'package:customer_app/modules/cart/domain/repositories/cart_repo.dart';
import 'package:customer_app/modules/cart/presentation/screens/cart_screen.dart';
import 'package:customer_app/modules/feed/domain/entities/feed_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order.dart';
import 'package:customer_app/modules/orders/domain/entities/order_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order_tracking.dart';
import 'package:customer_app/modules/orders/domain/repositories/orders_repo.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

Cart _cartB() {
  return Cart(
    id: 'cart-b',
    vendorId: 'kitchen-a',
    items: [
      CartItem(
        id: 'line-b',
        menuItemId: 'kabsa',
        menuItem: const MenuItem(id: 'kabsa', name: 'كبسة', price: 165, isSignature: false),
        quantity: 2,
        price: 165,
        saleUnit: 'حصة',
        livePrice: 165,
        liveSaleUnit: 'حصة',
      ),
    ],
    subtotal: 330,
    deliveryFee: 10,
    total: 340,
    reviewTotal: 340,
    reviewFingerprint: 'fp-b',
  );
}

class _CartRepo implements CartRepository {
  @override
  Future<Cart> getCart() async => _cartB();
  @override
  Future<Cart> addToCart(String menuItemId, int quantity, {String? idempotencyKey}) async => getCart();
  @override
  Future<Cart> acceptCartChanges(Cart cart) async => cart;
  @override
  Future<Cart> updateCartItem(String itemId, int quantity) async => getCart();
  @override
  Future<Cart> removeCartItem(String itemId) async => getCart();
  @override
  Future<void> clearCart() async {}
}

class _OrdersRepo implements OrdersRepository {
  bool failLookup = true;
  String? createdKey;
  CheckoutCartSnapshot? createdSnapshot;
  int lookups = 0;

  Order _order(String id, String number, double total, int quantity) {
    return Order(
      id: id,
      orderNumber: number,
      tracking: const OrderTracking(status: OrderStatus.pending),
      vendor: const Vendor(id: 'kitchen-a', name: 'مطبخ', rating: 0, ratingCount: 0, type: ''),
      address: const Address(
        id: 'addr',
        label: 'اختبار',
        streetAddress: 'موقع',
        city: 'الرياض',
        latitude: 24,
        longitude: 46,
        isDefault: true,
        isActive: true,
      ),
      items: [
        OrderItem(
          id: 'oi',
          menuItemId: 'kabsa',
          menuItem: const MenuItem(id: 'kabsa', name: 'كبسة', price: 165, isSignature: false),
          quantity: quantity,
          price: 165,
          saleUnit: 'حصة',
        ),
      ],
      subtotal: total - 10,
      deliveryFee: 10,
      total: total,
      createdAt: DateTime(2026, 12, 25),
      updatedAt: DateTime(2026, 12, 25),
    );
  }

  @override
  Future<Order> createOrder(
    String addressId, {
    String? notes,
    String? requestedReadyAt,
    String? orderType,
    String? idempotencyKey,
    CheckoutCartSnapshot? cartSnapshot,
  }) async {
    createdKey = idempotencyKey;
    createdSnapshot = cartSnapshot;
    return _order('order-b', 'ORD-2026-000202', 340, 2);
  }

  @override
  Future<List<Order>> getOrders() async => [];

  @override
  Future<Order> getOrderDetails(String orderId) async => _order('order-a', 'ORD-2026-000201', 175, 1);

  @override
  Future<Order> getCheckoutIntent(String idempotencyKey) async {
    lookups += 1;
    if (failLookup) {
      throw NetworkException.timeout();
    }
    if (idempotencyKey != 'checkout-a') {
      throw NetworkException.notFound();
    }
    return _order('order-a', 'ORD-2026-000201', 175, 1);
  }

  @override
  Future<void> cancelOrder(String orderId) async {}
}

class _AddressesRepo implements AddressesRepository {
  @override
  Future<List<Address>> getAddresses() async => [
        const Address(
          id: 'addr',
          label: 'اختبار',
          streetAddress: 'موقع',
          city: 'الرياض',
          latitude: 24,
          longitude: 46,
          isDefault: true,
          isActive: true,
        ),
      ];
  @override
  Future<Address?> getDefaultAddress() async => (await getAddresses()).first;
  @override
  Future<Address> addAddress(Address address) => throw UnimplementedError();
  @override
  Future<Address> updateAddress(String id, Address address) => throw UnimplementedError();
  @override
  Future<void> deleteAddress(String id) async {}
  @override
  Future<void> setDefaultAddress(String id) async {}
}

void main() {
  testWidgets('temporary restore failure keeps cart B independent from order A', (tester) async {
    SharedPreferences.setMockInitialValues({
      'user_id': 'customer-a',
      'cart_checkout_attempt_customer-a': jsonEncode({
        'userId': 'customer-a',
        'idempotencyKey': 'checkout-a',
        'addressId': 'addr',
        'orderType': 'ready_now',
        'notes': 'نفس الملاحظة',
        'cartId': 'cart-a',
        'reviewFingerprint': 'fp-a',
        'reviewTotal': 175,
      }),
    });
    final storage = LocalStorage();
    await storage.init();
    final orders = _OrdersRepo();
    final router = GoRouter(
      routes: [
        GoRoute(path: '/', builder: (_, __) => const CartScreen()),
        GoRoute(path: '/payment/:id', builder: (_, state) => Text('دفع ${state.pathParameters['id']}')),
      ],
    );
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          localStorageProvider.overrideWithValue(storage),
          cartRepositoryProvider.overrideWithValue(_CartRepo()),
          ordersRepositoryProvider.overrideWithValue(orders),
          addressesRepositoryProvider.overrideWithValue(_AddressesRepo()),
        ],
        child: MaterialApp.router(
          locale: const Locale('ar'),
          localizationsDelegates: const [
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
            AppLocalizations.delegate,
          ],
          supportedLocales: const [Locale('ar'), Locale('en')],
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('كبسة'), findsWidgets);
    expect(find.textContaining('340.00'), findsWidgets);
    expect(find.text('إعادة الاستعلام'), findsOneWidget);
    expect(find.textContaining('ORD-2026-000201'), findsNothing);
    expect(find.textContaining('دفع order-a'), findsNothing);

    await tester.tap(find.text('إتمام الطلب'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('متابعة للدفع'));
    await tester.pumpAndSettle();
    expect(orders.createdKey, isNot(equals('checkout-a')));
    expect(orders.createdKey, startsWith('checkout-'));
    expect(orders.createdSnapshot?.reviewFingerprint, 'fp-b');
    expect(orders.createdSnapshot?.reviewTotal, 340);
    expect(find.text('دفع order-b'), findsOneWidget);
  });

  testWidgets('retry after reconnect shows order A and keeps cart B', (tester) async {
    SharedPreferences.setMockInitialValues({
      'user_id': 'customer-a',
      'cart_checkout_attempt_customer-a': jsonEncode({
        'userId': 'customer-a',
        'idempotencyKey': 'checkout-a',
        'addressId': 'addr',
        'orderType': 'ready_now',
        'cartId': 'cart-a',
        'reviewFingerprint': 'fp-a',
        'reviewTotal': 175,
      }),
    });
    final storage = LocalStorage();
    await storage.init();
    final orders = _OrdersRepo();
    final router = GoRouter(routes: [GoRoute(path: '/', builder: (_, __) => const CartScreen())]);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          localStorageProvider.overrideWithValue(storage),
          cartRepositoryProvider.overrideWithValue(_CartRepo()),
          ordersRepositoryProvider.overrideWithValue(orders),
          addressesRepositoryProvider.overrideWithValue(_AddressesRepo()),
        ],
        child: MaterialApp.router(
          locale: const Locale('ar'),
          localizationsDelegates: const [
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
            AppLocalizations.delegate,
          ],
          supportedLocales: const [Locale('ar'), Locale('en')],
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('إعادة الاستعلام'), findsOneWidget);
    orders.failLookup = false;
    await tester.tap(find.text('إعادة الاستعلام'));
    await tester.pumpAndSettle();
    expect(find.textContaining('ORD-2026-000201'), findsOneWidget);
    expect(find.textContaining('175.00'), findsOneWidget);
    expect(find.textContaining('كبسة'), findsWidgets);
    expect(find.textContaining('340.00'), findsWidgets);
  });
}
