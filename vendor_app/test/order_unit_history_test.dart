import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/errors/failure.dart';
import 'package:vendor_app/core/utils/result.dart' as res;
import 'package:vendor_app/modules/orders/data/models/order_item_dto.dart';
import 'package:vendor_app/modules/orders/domain/entities/order.dart';
import 'package:vendor_app/modules/orders/domain/entities/order_item.dart';
import 'package:vendor_app/modules/orders/domain/repositories/orders_repo.dart';
import 'package:vendor_app/modules/orders/presentation/screens/order_detail_screen.dart';
import 'package:vendor_app/shared/enums/order_status.dart';
import 'package:vendor_app/shared/models/paged_result.dart';

class _OrdersRepo implements OrdersRepo {
  _OrdersRepo(this.order);
  final Order order;

  @override
  Future<res.Result<PagedResult<Order>, Failure>> getOrders({int page = 1, int limit = 20, OrderStatus? status}) {
    throw UnimplementedError();
  }

  @override
  Future<res.Result<Order, Failure>> getOrderById(String id) async => res.Success(order);

  @override
  Future<res.Result<Order, Failure>> acceptOrder(String id) => throw UnimplementedError();

  @override
  Future<res.Result<Order, Failure>> rejectOrder(String id, {String? reason}) => throw UnimplementedError();

  @override
  Future<res.Result<Order, Failure>> updateOrderStatus(String id, OrderStatus status) => throw UnimplementedError();
}

Order _order({String? saleUnit}) {
  return Order(
    id: 'order-legacy',
    customerName: 'عميل',
    status: OrderStatus.pending,
    totalAmount: 340,
    createdAt: DateTime(2026, 12, 24),
    items: [
      OrderItem(id: 'oi', name: 'كبسة اختبار المرحلة', quantity: 2, unitPrice: 165, saleUnit: saleUnit),
    ],
  );
}

void main() {
  test('chef order mapping keeps a missing stored unit empty', () {
    final dto = OrderItemDto.fromJson({
      'id': 'oi',
      'name': 'كبسة اختبار المرحلة',
      'quantity': 2,
      'unitPrice': 165,
      'saleUnit': null,
      'menuItem': {'name': 'كبسة اختبار المرحلة', 'saleUnit': 'علبة'},
    });
    expect(dto.saleUnit, isNull);
  });

  testWidgets('chef order screen shows the saved unit', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [ordersRepoProvider.overrideWithValue(_OrdersRepo(_order(saleUnit: 'علبة')))],
        child: const MaterialApp(home: OrderDetailScreen(orderId: 'order-legacy')),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('2 ×'), findsOneWidget);
    expect(find.textContaining('علبة'), findsOneWidget);
  });

  testWidgets('chef order screen does not invent a unit for a legacy order', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [ordersRepoProvider.overrideWithValue(_OrdersRepo(_order()))],
        child: const MaterialApp(home: OrderDetailScreen(orderId: 'order-legacy')),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('2 ×'), findsOneWidget);
    expect(find.textContaining('علبة'), findsNothing);
    expect(find.textContaining('حصة'), findsNothing);
  });
}
