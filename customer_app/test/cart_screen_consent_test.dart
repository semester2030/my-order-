import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/storage/local_storage.dart';
import 'package:customer_app/modules/addresses/domain/entities/address.dart';
import 'package:customer_app/modules/addresses/domain/repositories/addresses_repo.dart';
import 'package:customer_app/modules/cart/domain/entities/cart.dart';
import 'package:customer_app/modules/cart/domain/entities/cart_item.dart';
import 'package:customer_app/modules/cart/domain/repositories/cart_repo.dart';
import 'package:customer_app/modules/cart/presentation/screens/cart_screen.dart';
import 'package:customer_app/modules/feed/domain/entities/feed_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order.dart';
import 'package:customer_app/modules/orders/domain/repositories/orders_repo.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

Cart _reviewCart({
  required double livePrice,
  required String liveUnit,
  required int quantity,
  required String fingerprint,
}) {
  return Cart(
    id: 'cart-1',
    vendorId: 'kitchen-a',
    items: [
      CartItem(
        id: 'line-1',
        menuItemId: 'kabsa',
        menuItem: const MenuItem(id: 'kabsa', name: 'كبسة اختبار', price: 140, isSignature: false),
        quantity: quantity,
        price: 140,
        saleUnit: 'حصة',
        livePrice: livePrice,
        liveSaleUnit: liveUnit,
        priceChanged: livePrice != 140,
        unitChanged: liveUnit != 'حصة',
        needsReview: true,
      ),
    ],
    subtotal: 140.0 * quantity,
    deliveryFee: 10,
    total: 140.0 * quantity + 10,
    needsReview: true,
    reviewSubtotal: livePrice * quantity,
    reviewTotal: livePrice * quantity + 10,
    reviewFingerprint: fingerprint,
  );
}

class _CartRepo implements CartRepository {
  _CartRepo(this.cart);
  Cart cart;
  int acceptCalls = 0;
  String? lastFingerprint;

  @override
  Future<Cart> getCart() async => cart;

  @override
  Future<Cart> addToCart(String menuItemId, int quantity, {String? idempotencyKey}) async => cart;

  @override
  Future<Cart> acceptCartChanges(Cart seen) async {
    acceptCalls += 1;
    lastFingerprint = seen.reviewFingerprint;
    if (seen.reviewFingerprint == 'seen-150' || seen.reviewFingerprint == 'qty-2') {
      cart = _reviewCart(
        livePrice: 165,
        liveUnit: 'حصة',
        quantity: seen.items.first.quantity,
        fingerprint: 'seen-165',
      );
      throw Exception('تغيّرت السلة أثناء المراجعة');
    }
    cart = Cart(
      id: cart.id,
      vendorId: cart.vendorId,
      items: [
        CartItem(
          id: 'line-1',
          menuItemId: 'kabsa',
          menuItem: const MenuItem(id: 'kabsa', name: 'كبسة اختبار', price: 165, isSignature: false),
          quantity: cart.items.first.quantity,
          price: cart.items.first.livePrice ?? 165,
          saleUnit: cart.items.first.liveSaleUnit,
        ),
      ],
      subtotal: (cart.items.first.livePrice ?? 165) * cart.items.first.quantity,
      deliveryFee: 10,
      total: (cart.items.first.livePrice ?? 165) * cart.items.first.quantity + 10,
      reviewFingerprint: 'accepted',
    );
    return cart;
  }

  @override
  Future<Cart> updateCartItem(String itemId, int quantity) async => cart;

  @override
  Future<Cart> removeCartItem(String itemId) async => cart;

  @override
  Future<void> clearCart() async {}
}

class _OrdersRepo implements OrdersRepository {
  @override
  Future<Order> createOrder(String addressId, {String? notes, String? requestedReadyAt, String? orderType, String? idempotencyKey, cartSnapshot}) {
    throw UnimplementedError();
  }

  @override
  Future<List<Order>> getOrders() async => [];

  @override
  Future<Order> getOrderDetails(String orderId) => throw UnimplementedError();

  @override
  Future<Order> getCheckoutIntent(String idempotencyKey) => throw UnimplementedError();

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

Future<void> _pump(WidgetTester tester, _CartRepo repo) async {
  SharedPreferences.setMockInitialValues({'user_id': 'customer-a'});
  final storage = LocalStorage();
  await storage.init();
  final router = GoRouter(
    routes: [GoRoute(path: '/', builder: (_, __) => const CartScreen())],
  );
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        localStorageProvider.overrideWithValue(storage),
        cartRepositoryProvider.overrideWithValue(repo),
        ordersRepositoryProvider.overrideWithValue(_OrdersRepo()),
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
}

void main() {
  testWidgets('CartScreen rejects stale 150 consent after chef moves price to 165', (tester) async {
    final repo = _CartRepo(_reviewCart(livePrice: 150, liveUnit: 'حصة', quantity: 1, fingerprint: 'seen-150'));
    await _pump(tester, repo);
    expect(find.textContaining('السعر السابق 140.00'), findsOneWidget);
    expect(find.textContaining('السعر الجديد 150.00'), findsOneWidget);
    expect(find.textContaining('الإجمالي المحدّث 160.00'), findsOneWidget);

    await tester.tap(find.text('أوافق على السعر والوحدة الحاليين'));
    await tester.pumpAndSettle();

    expect(repo.acceptCalls, 1);
    expect(find.textContaining('السعر الجديد 165.00'), findsOneWidget);
    expect(find.textContaining('الإجمالي المحدّث 175.00'), findsOneWidget);
    expect(find.text('أوافق على السعر والوحدة الحاليين'), findsOneWidget);
    expect(find.text('أرفض السعر الحالي وأبقي السلة للمراجعة'), findsOneWidget);
  });

  testWidgets('CartScreen shows unit change during review', (tester) async {
    final repo = _CartRepo(_reviewCart(livePrice: 140, liveUnit: 'علبة', quantity: 1, fingerprint: 'unit'));
    await _pump(tester, repo);
    expect(find.textContaining('وحدة البيع السابقة حصة'), findsOneWidget);
    expect(find.textContaining('الوحدة الجديدة علبة'), findsOneWidget);
  });

  testWidgets('CartScreen rejects consent after quantity increased before review', (tester) async {
    final repo = _CartRepo(_reviewCart(livePrice: 150, liveUnit: 'حصة', quantity: 2, fingerprint: 'qty-2'));
    await _pump(tester, repo);
    expect(find.textContaining('الإجمالي المحدّث 310.00'), findsOneWidget);

    await tester.tap(find.text('أوافق على السعر والوحدة الحاليين'));
    await tester.pumpAndSettle();

    expect(repo.acceptCalls, 1);
    expect(find.textContaining('السعر الجديد 165.00'), findsOneWidget);
    expect(find.textContaining('الإجمالي المحدّث 340.00'), findsOneWidget);
    expect(find.text('أرفض السعر الحالي وأبقي السلة للمراجعة'), findsOneWidget);
  });
}
