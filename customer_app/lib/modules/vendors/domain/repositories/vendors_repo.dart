import '../entities/vendor.dart';
import '../entities/menu_item.dart';

/// بيانات طلب احجز الطباخ / طلب طباخة
class CreateEventRequestParams {
  final String vendorId;
  final String requestType;
  final String scheduledDate;
  /// للطبخ المنزلي فقط — للذبائح/الشوي يُرسل [mealSlot] بدلاً منه.
  final String? scheduledTime;
  /// طبخ ذبائح/شواء: `lunch` | `dinner`. طبخ منزلي: `breakfast` | `lunch` | `dinner` أو اتركه فارغاً مع [scheduledTime].
  final String? mealSlot;
  final int guestsCount;
  final String? addressId;
  final List<Map<String, dynamic>> addOns;
  final List<String>? dishIds;
  final String? offerId;
  /// أطباق مخصصة بنص حر — العميل يكتب ما يريد (كبسة، إدام، سلطة...)
  final String? customDishNames;
  final bool? delivery;
  final String? notes;
  final String? idempotencyKey;

  const CreateEventRequestParams({
    required this.vendorId,
    required this.requestType,
    required this.scheduledDate,
    this.scheduledTime,
    this.mealSlot,
    this.guestsCount = 1,
    this.addressId,
    this.addOns = const [],
    this.dishIds,
    this.offerId,
    this.customDishNames,
    this.delivery,
    this.notes,
    this.idempotencyKey,
  });
}

/// خدمة مطلوبة في طلب المناسبة
class PrivateEventServiceRequest {
  final String serviceType; // buffet, desserts, drinks, staff
  final int guestsCount;
  final String? notes;

  const PrivateEventServiceRequest({
    required this.serviceType,
    required this.guestsCount,
    this.notes,
  });
}

/// بيانات طلب مناسبة خاصة
class CreatePrivateEventRequestParams {
  final String vendorId;
  final String? addressId;
  final String eventType; // wedding, graduation, henna, engagement, other
  final String eventDate; // YYYY-MM-DD
  final String eventTime; // HH:mm
  final int guestsCount;
  final List<PrivateEventServiceRequest> services;
  final String? notes;
  final String? offerId;
  final String? idempotencyKey;
  final num? expectedQuotedAmount;
  final String? expectedPriceMode;
  final int? expectedGuestsCount;
  final String? expectedOfferUnit;

  const CreatePrivateEventRequestParams({
    required this.vendorId,
    this.addressId,
    required this.eventType,
    required this.eventDate,
    required this.eventTime,
    this.guestsCount = 1,
    required this.services,
    this.notes,
    this.offerId,
    this.idempotencyKey,
    this.expectedQuotedAmount,
    this.expectedPriceMode,
    this.expectedGuestsCount,
    this.expectedOfferUnit,
  });
}

abstract class VendorsRepository {
  Future<Vendor> getVendor(String vendorId);
  Future<List<MenuItem>> getVendorMenu(String vendorId);
  Future<List<MenuItem>> getSignatureItems(String vendorId);
  Future<void> createEventRequest(CreateEventRequestParams params);
  /// طلبات احجز الطباخ لطبخ الذبائح والشواء فقط (تُصفّى من استجابة «طلباتي»).
  Future<List<Map<String, dynamic>>> getMyChefBookingRequests();
  /// طلبات الطبخ المنزلي فقط (`request_type == home_cooking`).
  Future<List<Map<String, dynamic>>> getMyHomeCookingRequests();
  Future<Map<String, dynamic>> getMyHomeCookingRequestById(String requestId);
  /// حجز ذبائح/شواء فقط — للتفاصيل والدفع.
  Future<Map<String, dynamic>> getMyChefBookingRequestById(String requestId);
  /// أي طلب `event-requests` يخص العميل (طبخ منزلي أو ذبائح/شواء) — للتقييم الموحّد.
  Future<Map<String, dynamic>> getMyCustomerEventRequestById(String requestId);
  Future<Map<String, dynamic>> confirmChefServiceCompletion(String requestId);
  Future<void> declareHomeCookingPayment(
    String requestId, {
    required String paymentMethod,
    String? paymentReference,
    String? notes,
  });
  Future<void> declareCashPaid(String requestId);
  /// بدء دفع بالبطاقة بعد عرض السعر — طبخ منزلي أو ذبائح أو شواء (`POST /payments/initiate-home-cooking`).
  Future<Map<String, dynamic>> initiateHomeCookingCardPayment(
    String eventRequestId,
    String method,
  );
  /// إغلاق الطلب بعد تأكيد الاستلام — يعيد السجل بما فيه رمز الإتمام.
  Future<Map<String, dynamic>> confirmHomeCookingReceipt(String requestId);
  Future<void> cancelMyEventRequest(String requestId);
  Future<List<Map<String, dynamic>>> getVendorEventOffers(String vendorId);
  Future<Map<String, dynamic>> createPrivateEventRequest(CreatePrivateEventRequestParams params);
  Future<List<Map<String, dynamic>>> getMyPrivateEventRequests();
  Future<Map<String, dynamic>> getMyPrivateEventRequestById(String requestId);
  Future<Map<String, dynamic>> actOnMyPrivateEventRequest(String requestId, String action, {Map<String, dynamic>? body});
}
