import 'dart:convert';

import 'checkout_cart_snapshot.dart';

class CheckoutAttempt {
  const CheckoutAttempt({
    required this.userId,
    required this.idempotencyKey,
    required this.addressId,
    this.notes,
    this.requestedReadyAt,
    this.orderType,
    this.cartId,
    this.reviewFingerprint,
    this.reviewTotal,
    this.snapshot,
  });

  final String userId;
  final String idempotencyKey;
  final String addressId;
  final String? notes;
  final String? requestedReadyAt;
  final String? orderType;
  final String? cartId;
  final String? reviewFingerprint;
  final double? reviewTotal;
  final CheckoutCartSnapshot? snapshot;

  String get storageKey => 'cart_checkout_attempt_$userId';

  bool matchesCart({String? cartId, String? reviewFingerprint}) {
    if ((this.reviewFingerprint ?? '').isEmpty && (this.cartId ?? '').isEmpty) {
      return false;
    }
    if ((this.cartId ?? '').isNotEmpty && (cartId ?? '').isNotEmpty && this.cartId != cartId) {
      return false;
    }
    if ((this.reviewFingerprint ?? '').isNotEmpty &&
        (reviewFingerprint ?? '').isNotEmpty &&
        this.reviewFingerprint != reviewFingerprint) {
      return false;
    }
    return true;
  }

  Map<String, dynamic> toJson() => {
        'userId': userId,
        'idempotencyKey': idempotencyKey,
        'addressId': addressId,
        'notes': notes,
        'requestedReadyAt': requestedReadyAt,
        'orderType': orderType,
        'cartId': cartId,
        'reviewFingerprint': reviewFingerprint,
        'reviewTotal': reviewTotal,
        'snapshot': snapshot?.toJson(),
      };

  static CheckoutAttempt? fromJson(String? raw, String userId) {
    if (raw == null || raw.isEmpty) return null;
    final data = jsonDecode(raw);
    if (data is! Map<String, dynamic>) return null;
    if (data['userId'] != userId) return null;
    final key = data['idempotencyKey'] as String?;
    final addressId = data['addressId'] as String?;
    if (key == null || addressId == null) return null;
    final snapshot = CheckoutCartSnapshot.fromJson(data['snapshot']);
    return CheckoutAttempt(
      userId: userId,
      idempotencyKey: key,
      addressId: addressId,
      notes: data['notes'] as String?,
      requestedReadyAt: data['requestedReadyAt'] as String?,
      orderType: data['orderType'] as String?,
      cartId: data['cartId'] as String? ?? snapshot?.cartId,
      reviewFingerprint: data['reviewFingerprint'] as String? ?? snapshot?.reviewFingerprint,
      reviewTotal: (data['reviewTotal'] as num?)?.toDouble() ?? snapshot?.reviewTotal,
      snapshot: snapshot,
    );
  }
}
