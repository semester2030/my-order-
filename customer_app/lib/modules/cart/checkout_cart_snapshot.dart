import 'domain/entities/cart.dart';

class CheckoutCartSnapshot {
  const CheckoutCartSnapshot({
    required this.cartId,
    required this.reviewFingerprint,
    required this.items,
    required this.reviewDeliveryFee,
    required this.reviewTotal,
  });

  final String cartId;
  final String reviewFingerprint;
  final List<Map<String, dynamic>> items;
  final double reviewDeliveryFee;
  final double reviewTotal;

  factory CheckoutCartSnapshot.fromCart(Cart cart) {
    return CheckoutCartSnapshot(
      cartId: cart.id,
      reviewFingerprint: cart.reviewFingerprint,
      items: cart.items
          .map(
            (item) => {
              'id': item.id,
              'quantity': item.quantity,
              'livePrice': item.livePrice,
              'liveSaleUnit': item.liveSaleUnit,
            },
          )
          .toList(),
      reviewDeliveryFee: cart.deliveryFee,
      reviewTotal: cart.reviewTotal > 0 ? cart.reviewTotal : cart.total,
    );
  }

  Map<String, dynamic> toJson() => {
        'cartId': cartId,
        'reviewFingerprint': reviewFingerprint,
        'items': items,
        'reviewDeliveryFee': reviewDeliveryFee,
        'reviewTotal': reviewTotal,
      };

  static CheckoutCartSnapshot? fromJson(dynamic data) {
    if (data is! Map) return null;
    final cartId = data['cartId'] as String?;
    final fingerprint = data['reviewFingerprint'] as String?;
    if (cartId == null || fingerprint == null) return null;
    final rawItems = data['items'];
    return CheckoutCartSnapshot(
      cartId: cartId,
      reviewFingerprint: fingerprint,
      items: rawItems is List
          ? rawItems.whereType<Map>().map((item) => Map<String, dynamic>.from(item)).toList()
          : const [],
      reviewDeliveryFee: (data['reviewDeliveryFee'] as num?)?.toDouble() ?? 0,
      reviewTotal: (data['reviewTotal'] as num?)?.toDouble() ?? 0,
    );
  }
}
