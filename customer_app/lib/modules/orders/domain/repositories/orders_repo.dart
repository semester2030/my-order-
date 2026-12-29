import '../../../cart/checkout_cart_snapshot.dart';
import '../entities/order.dart';

abstract class OrdersRepository {
  Future<Order> createOrder(
    String addressId, {
    String? notes,
    String? requestedReadyAt,
    String? orderType,
    String? idempotencyKey,
    CheckoutCartSnapshot? cartSnapshot,
  });
  Future<List<Order>> getOrders();
  Future<Order> getOrderDetails(String orderId);
  Future<Order> getCheckoutIntent(String idempotencyKey);
  Future<void> cancelOrder(String orderId);
}
