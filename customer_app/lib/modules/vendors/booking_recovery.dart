import 'package:customer_app/core/errors/network_exceptions.dart';
import 'package:customer_app/core/network/interceptors/error_interceptor.dart';
import 'package:dio/dio.dart';

const attemptMissingMessage = 'لا يوجد حجز لهذا المفتاح';

/// يفك غلاف DioException كما يفعل مستودع الإنشاء.
Object unwrapNetworkError(Object error) {
  if (error is NetworkException) return error;
  if (error is DioException) {
    if (error.error is NetworkException) return error.error as NetworkException;
    final status = error.response?.statusCode;
    return NetworkException(
      message: ErrorInterceptor.messageFromBody(
        error.response?.data,
        fallback: error.message ?? 'Unknown error',
      ),
      statusCode: status,
    );
  }
  return error;
}

/// الاستعادة الآلية لحالات النتيجة المجهولة فقط.
bool isUnknownBookingOutcome(Object error) {
  final resolved = unwrapNetworkError(error);
  if (resolved is NetworkException) {
    final code = resolved.statusCode;
    if (code == null) return true;
    return code >= 500;
  }
  return true;
}

bool isBookingConflict(Object error) {
  final resolved = unwrapNetworkError(error);
  return resolved is NetworkException && resolved.statusCode == 409;
}

/// الغياب المؤكد فقط يسمح بفحص شروط حجز جديد. أي خطأ آخر يُبقي المسودة والمفتاح.
bool isConfirmedMissingAttempt(Object error) {
  final resolved = unwrapNetworkError(error);
  return resolved is NetworkException &&
      resolved.statusCode == 404 &&
      resolved.message.contains(attemptMissingMessage);
}

/// مسار الاستعادة غير موجود في الخادم القديم. لا يُعامل كغياب الحجز.
bool isMissingRecoveryRoute(Object error) {
  final resolved = unwrapNetworkError(error);
  return resolved is NetworkException &&
      resolved.statusCode == 404 &&
      !resolved.message.contains(attemptMissingMessage);
}

String _text(dynamic value) => value == null ? '' : value.toString().trim();

String _day(dynamic value) {
  final text = _text(value);
  return text.length >= 10 ? text.substring(0, 10) : text;
}

String _time(dynamic value) {
  final text = _text(value);
  return text.length >= 5 ? text.substring(0, 5) : text;
}

List<String> _ids(dynamic value) {
  if (value is! List) return const [];
  final ids = value.map((item) => item.toString()).where((item) => item.isNotEmpty).toList()
    ..sort();
  return ids;
}

List<String> _addonNames(dynamic value) {
  if (value is! List) return const [];
  final names = <String>[];
  for (final item in value) {
    if (item is Map && item['name'] != null) {
      names.add(item['name'].toString().trim());
    }
  }
  names.sort();
  return names;
}

bool chefBookingMatchesDraft(Map recovered, Map draft) {
  final recoveredDishes = _ids(recovered['dishIds'] ?? recovered['dish_ids']);
  final draftDishes = _ids(draft['dishIds']);
  final recoveredAddons = _addonNames(recovered['addOns'] ?? recovered['add_ons']);
  final draftAddons = _addonNames(draft['addOns']);
  return _text(recovered['vendorId'] ?? recovered['vendor_id']) == _text(draft['vendorId']) &&
      _text(recovered['requestType'] ?? recovered['request_type']) == _text(draft['requestType']) &&
      _day(recovered['scheduledDate'] ?? recovered['scheduled_date']) == _day(draft['scheduledDate']) &&
      (_text(draft['scheduledTime']).isEmpty ||
          _time(recovered['scheduledTime'] ?? recovered['scheduled_time']) == _time(draft['scheduledTime'])) &&
      _text(recovered['mealSlot'] ?? recovered['meal_slot']) == _text(draft['mealSlot']) &&
      (_text(recovered['addressId'] ?? recovered['address_id'])) == _text(draft['addressId']) &&
      _text(recovered['delivery']) == _text(draft['delivery']) &&
      _text(recovered['guestsCount'] ?? recovered['guests_count'] ?? 1) ==
          _text(draft['guestsCount'] ?? 1) &&
      recoveredDishes.join(',') == draftDishes.join(',') &&
      recoveredAddons.join(',') == draftAddons.join(',') &&
      _text(recovered['customDishNames'] ?? recovered['custom_dish_names']) ==
          _text(draft['customDishNames']) &&
      _text(recovered['notes']) == _text(draft['notes']);
}

List<String> canonicalPrivateServices(dynamic services, {String? offerServiceType, int? guestsCount}) {
  final rows = <Map<String, String>>[];
  if (services is List) {
    for (final item in services) {
      if (item is! Map) continue;
      final type = _text(item['serviceType'] ?? item['service_type']);
      if (type.isEmpty) continue;
      rows.add({
        'serviceType': type,
        'guestsCount': _text(item['guestsCount'] ?? item['guests_count']),
        'notes': _text(item['notes']),
      });
    }
  } else if (services is Map) {
    services.forEach((key, value) {
      final type = _text(key);
      if (type.isEmpty) return;
      rows.add({
        'serviceType': type,
        'guestsCount': _text(value),
        'notes': '',
      });
    });
  }
  final offerType = _text(offerServiceType);
  if (offerType.isNotEmpty && !rows.any((row) => row['serviceType'] == offerType)) {
    final onlyDefaultBuffet = offerType != 'buffet' && rows.length == 1 && rows.first['serviceType'] == 'buffet';
    if (onlyDefaultBuffet) {
      rows[0] = {
        'serviceType': offerType,
        'guestsCount': _text(guestsCount ?? rows.first['guestsCount']),
        'notes': rows.first['notes'] ?? '',
      };
    } else {
      rows.add({
        'serviceType': offerType,
        'guestsCount': _text(guestsCount ?? ''),
        'notes': '',
      });
    }
  }
  rows.sort((a, b) => a['serviceType']!.compareTo(b['serviceType']!));
  return rows.map((row) => '${row['serviceType']}|${row['guestsCount']}|${row['notes']}').toList();
}

bool privateBookingMatchesDraft(Map recovered, Map draft) {
  final recoveredServices = canonicalPrivateServices(
    recovered['services'],
    offerServiceType: draft['offerServiceType']?.toString(),
    guestsCount: int.tryParse(_text(draft['guestsCount'])),
  );
  final draftServices = canonicalPrivateServices(
    draft['services'] ?? draft['serviceGuests'],
    offerServiceType: draft['offerServiceType']?.toString(),
    guestsCount: int.tryParse(_text(draft['guestsCount'])),
  );
  // المبلغ الحي أو نوع الباقة الحالي لا يعيدان تعريف نية سبق قبولها.
  return _text(recovered['vendorId'] ?? recovered['vendor_id']) == _text(draft['vendorId']) &&
      _text(recovered['offerId'] ?? recovered['offer_id']) == _text(draft['offerId']) &&
      _day(recovered['eventDate'] ?? recovered['event_date']) == _day(draft['eventDate']) &&
      _time(recovered['eventTime'] ?? recovered['event_time']) == _time(draft['eventTime']) &&
      _text(recovered['guestsCount'] ?? recovered['guests_count']) == _text(draft['guestsCount']) &&
      _text(recovered['addressId'] ?? recovered['address_id']) == _text(draft['addressId']) &&
      _text(recovered['eventType'] ?? recovered['event_type']) == _text(draft['eventType']) &&
      _text(recovered['notes']) == _text(draft['notes']) &&
      recoveredServices.join(',') == draftServices.join(',');
}
