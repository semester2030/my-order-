import 'package:customer_app/core/errors/network_exceptions.dart';
import 'package:customer_app/modules/vendors/booking_recovery.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('unknown outcomes can recover, conflicts cannot', () {
    expect(isUnknownBookingOutcome(NetworkException.timeout()), isTrue);
    expect(isUnknownBookingOutcome(NetworkException.serverError()), isTrue);
    expect(isBookingConflict(NetworkException.conflict(message: 'مختلف')), isTrue);
    expect(isUnknownBookingOutcome(NetworkException.conflict(message: 'مختلف')), isFalse);
    expect(isUnknownBookingOutcome(NetworkException.badRequest()), isFalse);
    expect(
      isConfirmedMissingAttempt(NetworkException.notFound(message: 'لا يوجد حجز لهذا المفتاح')),
      isTrue,
    );
    expect(isConfirmedMissingAttempt(NetworkException.notFound()), isFalse);
    expect(isMissingRecoveryRoute(NetworkException.notFound()), isTrue);
    expect(isConfirmedMissingAttempt(NetworkException.timeout()), isFalse);
  });

  test('dio recovery errors unwrap like the create repository', () {
    final missing = DioException(
      requestOptions: RequestOptions(path: '/private-event-requests/attempt/x'),
      response: Response(
        requestOptions: RequestOptions(path: '/private-event-requests/attempt/x'),
        statusCode: 404,
        data: {'message': 'لا يوجد حجز لهذا المفتاح'},
      ),
      error: NetworkException.notFound(message: 'لا يوجد حجز لهذا المفتاح'),
    );
    final oldRoute = DioException(
      requestOptions: RequestOptions(path: '/private-event-requests/attempt/x'),
      response: Response(
        requestOptions: RequestOptions(path: '/private-event-requests/attempt/x'),
        statusCode: 404,
        data: {'message': 'Cannot GET /api/private-event-requests/attempt/x'},
      ),
      error: NetworkException.notFound(message: 'Cannot GET /api/private-event-requests/attempt/x'),
    );
    expect(isConfirmedMissingAttempt(missing), isTrue);
    expect(isMissingRecoveryRoute(oldRoute), isTrue);
    expect(isConfirmedMissingAttempt(oldRoute), isFalse);
  });

  test('recovered chef booking must match the saved draft', () {
    final draft = {
      'vendorId': 'v1',
      'requestType': 'home_cooking',
      'scheduledDate': '2026-12-30',
      'scheduledTime': '19:00',
      'mealSlot': 'dinner',
      'addressId': '',
      'delivery': false,
      'guestsCount': 2,
      'dishIds': ['b', 'a'],
      'addOns': [
        {'name': 'سلطة'}
      ],
      'customDishNames': '',
      'notes': 'بدون بصل',
    };
    final same = {
      'vendor_id': 'v1',
      'request_type': 'home_cooking',
      'scheduled_date': '2026-12-30',
      'scheduled_time': '19:00:00',
      'meal_slot': 'dinner',
      'address_id': null,
      'delivery': false,
      'guests_count': 2,
      'dish_ids': ['a', 'b'],
      'add_ons': [
        {'name': 'سلطة', 'price': 10}
      ],
      'custom_dish_names': null,
      'notes': 'بدون بصل',
    };
    expect(chefBookingMatchesDraft(same, draft), isTrue);
    expect(
      chefBookingMatchesDraft({...same, 'notes': 'عنوان مختلف'}, draft),
      isFalse,
    );
  });

  test('quote recovery keeps identity after the chef sets a later price', () {
    final draft = {
      'vendorId': 'v1',
      'offerId': 'pack',
      'eventDate': '2027-01-10',
      'eventTime': '18:00',
      'guestsCount': 8,
      'addressId': 'addr',
      'eventType': 'other',
      'notes': '',
      'quotedAmount': null,
      'priceMode': 'quote',
      'services': [
        {'serviceType': 'buffet', 'guestsCount': 8}
      ],
    };
    final recovered = {
      'vendorId': 'v1',
      'offerId': 'pack',
      'eventDate': '2027-01-10',
      'eventTime': '18:00',
      'guestsCount': 8,
      'addressId': 'addr',
      'eventType': 'other',
      'notes': null,
      'quotedAmount': 1800,
      'priceMode': 'quote',
      'services': [
        {'serviceType': 'buffet', 'guestsCount': 8}
      ],
    };
    expect(privateBookingMatchesDraft(recovered, draft), isTrue);
  });
}
