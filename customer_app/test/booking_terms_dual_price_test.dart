import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/core/utils/formatters.dart';
import 'package:customer_app/modules/vendors/presentation/screens/my_private_event_requests_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _BookingApi extends Fake implements ApiClient {
  @override
  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/private-event-requests/legacy-dual')) {
      return Response<T>(
        requestOptions: RequestOptions(path: path),
        data: {
          'id': 'legacy-dual',
          'status': 'accepted',
          'offerTitle': 'باقة السعرين',
          'offerId': 'offer-dual',
          'offerUnit': 'باقة',
          'offerTerms': '90.5 للشخص · 1500 إجمالي · حد أدنى 8',
          'eventDate': '2026-12-30',
          'eventTime': '19:00',
          'guestsCount': 8,
          'quotedAmount': 1500,
          'priceMode': 'priced',
        } as T,
      );
    }
    throw StateError('Unexpected path $path');
  }
}

void main() {
  test('legacy dual-price terms adopt the recorded package total', () {
    expect(
      Formatters.bookingTermsSummary(
        offerTerms: '90.5 للشخص · 1500 إجمالي · حد أدنى 8',
        quotedAmount: 1500,
        offerUnit: 'باقة',
      ),
      contains('المبلغ المعتمد 1500 إجمالي الباقة'),
    );
  });

  testWidgets('customer booking terms match the recorded total', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_BookingApi())],
        child: const MaterialApp(
          home: MyPrivateEventRequestDetailScreen(requestId: 'legacy-dual'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('90.5 للشخص'), findsOneWidget);
    expect(find.textContaining('1500 إجمالي'), findsOneWidget);
    expect(find.textContaining('المبلغ المعتمد 1500 إجمالي الباقة'), findsOneWidget);
    expect(find.text('المبلغ: 1500'), findsOneWidget);
    expect(find.text('الوحدة: باقة'), findsOneWidget);
  });
}
