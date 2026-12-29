import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/modules/addresses/domain/entities/address.dart';
import 'package:customer_app/modules/feed/domain/entities/feed_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order.dart';
import 'package:customer_app/modules/orders/domain/entities/order_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order_tracking.dart';
import 'package:customer_app/modules/orders/domain/repositories/orders_repo.dart';
import 'package:customer_app/modules/orders/presentation/screens/order_tracking_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _OrdersRepo implements OrdersRepository {
  _OrdersRepo(this.order);
  final Order order;

  @override
  Future<Order> createOrder(String addressId, {String? notes, String? requestedReadyAt, String? orderType, String? idempotencyKey, cartSnapshot}) {
    throw UnimplementedError();
  }

  @override
  Future<List<Order>> getOrders() async => [order];

  @override
  Future<Order> getOrderDetails(String orderId) async => order;

  @override
  Future<Order> getCheckoutIntent(String idempotencyKey) async => order;

  @override
  Future<void> cancelOrder(String orderId) async {}
}

Order _order({String? saleUnit}) {
  return Order(
    id: 'order-legacy',
    orderNumber: 'ORD-2026-000034',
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
        menuItem: const MenuItem(id: 'kabsa', name: 'كبسة اختبار المرحلة', price: 99, isSignature: false),
        quantity: 2,
        price: 165,
        saleUnit: saleUnit,
      ),
    ],
    subtotal: 330,
    deliveryFee: 10,
    total: 340,
    createdAt: DateTime(2026, 12, 24),
    updatedAt: DateTime(2026, 12, 24),
  );
}

Future<void> _pump(WidgetTester tester, Order order) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [ordersRepositoryProvider.overrideWithValue(_OrdersRepo(order))],
      child: const MaterialApp(
        locale: Locale('ar'),
        localizationsDelegates: [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: [Locale('ar'), Locale('en')],
        home: OrderTrackingScreen(orderId: 'order-legacy'),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('saved unit stays on the customer order screen after catalog change', (tester) async {
    await _pump(tester, _order(saleUnit: 'علبة'));
    expect(find.textContaining('كبسة اختبار المرحلة'), findsOneWidget);
    expect(find.textContaining('الكمية: 2 · علبة'), findsOneWidget);
    expect(find.textContaining('165.00 SAR'), findsOneWidget);
  });

  testWidgets('legacy order without stored unit does not inherit the current catalog unit', (tester) async {
    await _pump(tester, _order());
    expect(find.textContaining('الكمية: 2'), findsOneWidget);
    expect(find.textContaining('علبة'), findsNothing);
    expect(find.textContaining('حصة'), findsNothing);
  });
}
