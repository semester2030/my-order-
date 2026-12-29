import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/vendors/presentation/screens/my_private_event_requests_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _QuoteApi extends Fake implements ApiClient {
  _QuoteApi(this.amount, this.version, this.status, this.prompt);

  final num amount;
  final int version;
  final String status;
  final String prompt;

  @override
  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: {
        'id': 'booking-1',
        'status': status,
        'offerTitle': 'باقة تسعير',
        'offerId': 'pack',
        'offerUnit': 'باقة',
        'offerTerms': status == 'quoted' ? 'عرض الشيف' : 'عرض الشيف · المبلغ المعتمد 250',
        'eventDate': '2026-12-30',
        'eventTime': '18:00',
        'guestsCount': 8,
        'quotedAmount': amount,
        'quoteVersion': version,
        'priceMode': 'quote',
        'customerPrompt': prompt,
        'nextActor': 'customer',
      } as T,
    );
  }
}

Future<void> _pump(WidgetTester tester, ApiClient api) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [apiClientProvider.overrideWithValue(api)],
      child: const MaterialApp(
        home: MyPrivateEventRequestDetailScreen(requestId: 'booking-1'),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('quoted screen shows chef offer awaiting approval', (tester) async {
    await _pump(tester, _QuoteApi(200, 1, 'quoted', 'عرض الشيف ٢٠٠ ريال بانتظار موافقتك'));
    expect(find.text('عرض الشيف ٢٠٠ ريال بانتظار موافقتك'), findsOneWidget);
    expect(find.text('الموافقة على العرض'), findsOneWidget);
    expect(find.textContaining('الشروط:'), findsOneWidget);
    expect(find.textContaining('المبلغ المعتمد'), findsNothing);
  });

  testWidgets('accepted current quote shows approved amount', (tester) async {
    await _pump(
      tester,
      _QuoteApi(250, 2, 'payment_pending', 'المبلغ المعتمد ٢٥٠ ريالًا'),
    );
    expect(find.text('المبلغ المعتمد ٢٥٠ ريالًا'), findsOneWidget);
  });
}
