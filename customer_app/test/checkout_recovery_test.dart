import 'dart:convert';

import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/storage/local_storage.dart';
import 'package:customer_app/modules/addresses/domain/entities/address.dart';
import 'package:customer_app/modules/addresses/domain/repositories/addresses_repo.dart';
import 'package:customer_app/modules/cart/domain/entities/cart.dart';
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

class _EmptyCartRepo implements CartRepository {
  @override
  Future<Cart> getCart() async => const Cart(
        id: 'cart-1',
        items: [],
        subtotal: 0,
        deliveryFee: 0,
        total: 0,
      );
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
  int lookups = 0;
  @override
  Future<Order> createOrder(String addressId, {String? notes, String? requestedReadyAt, String? orderType, String? idempotencyKey, cartSnapshot}) {
    throw Exception('الرد لم يصل');
  }

  @override
  Future<List<Order>> getOrders() async => [];

  @override
  Future<Order> getOrderDetails(String orderId) => getCheckoutIntent('checkout-saved');

  @override
  Future<Order> getCheckoutIntent(String idempotencyKey) async {
    lookups += 1;
    if (idempotencyKey != 'checkout-saved') {
      throw Exception('محاولة أخرى');
    }
    return Order(
      id: 'order-1',
      orderNumber: 'ORD-2026-000099',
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
          menuItem: const MenuItem(id: 'kabsa', name: 'كبسة', price: 140, isSignature: false),
          quantity: 1,
          price: 140,
          saleUnit: 'حصة',
        ),
      ],
      subtotal: 140,
      deliveryFee: 10,
      total: 150,
      createdAt: DateTime(2026, 12, 24),
      updatedAt: DateTime(2026, 12, 24),
    );
  }

  @override
  Future<void> cancelOrder(String orderId) async {}
}

class _AddressesRepo implements AddressesRepository {
  @override
  Future<List<Address>> getAddresses() async => [];
  @override
  Future<Address?> getDefaultAddress() async => null;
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
  testWidgets('CartScreen recovers saved order after lost checkout reply', (tester) async {
    SharedPreferences.setMockInitialValues({
      'user_id': 'customer-a',
      'cart_checkout_attempt_customer-a': jsonEncode({
        'userId': 'customer-a',
        'idempotencyKey': 'checkout-saved',
        'addressId': 'addr',
        'orderType': 'scheduled',
        'notes': 'بدون بصل',
      }),
      'cart_checkout_attempt_customer-b': jsonEncode({
        'userId': 'customer-b',
        'idempotencyKey': 'other-account',
        'addressId': 'addr',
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
          cartRepositoryProvider.overrideWithValue(_EmptyCartRepo()),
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
    expect(find.textContaining('ORD-2026-000099'), findsOneWidget);
    expect(find.textContaining('150.00'), findsOneWidget);
    expect(orders.lookups, 1);
    expect(await storage.getString('cart_checkout_attempt_customer-a'), isNull);
    expect(await storage.getString('cart_checkout_attempt_customer-b'), isNotNull);
  });
}
