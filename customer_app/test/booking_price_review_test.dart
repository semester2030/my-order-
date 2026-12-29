import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/vendors/presentation/screens/request_private_event_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _BookingApi extends Fake implements ApiClient {
  _BookingApi(this.priceHalalas, this.saleUnit, this.minGuests);

  final int priceHalalas;
  final String saleUnit;
  final int minGuests;

  @override
  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    final Object data;
    if (path == '/vendors/demo') {
      data = {
        'id': 'demo',
        'name': 'مطبخ الولائم',
        'rating': 0,
        'rating_count': 0,
        'type': 'events',
        'address': 'حي الاختبار',
        'phone_number': '',
        'is_active': true,
        'is_accepting_orders': true,
        'provider_category': 'private_events',
      };
    } else if (path == '/menu/vendor/demo') {
      data = [];
    } else if (path == '/addresses') {
      data = [];
    } else if (path == '/kitchen-experience/vendors/demo') {
      data = {
        'enabled': true,
        'circles': [
          {
            'key': 'buffets',
            'offers': [
              {
                'id': 'pack',
                'name': 'باقة مراجعة',
                'saleUnit': saleUnit,
                'priceHalalas': priceHalalas,
                'priceMode': 'priced',
                'minGuests': minGuests,
                'serviceType': 'buffet',
              },
            ],
          },
        ],
      };
    } else {
      throw StateError('Unexpected path $path');
    }
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: data as T,
    );
  }
}

Future<void> _pump(WidgetTester tester, ApiClient api) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [apiClientProvider.overrideWithValue(api)],
      child: const MaterialApp(
        locale: Locale('ar'),
        localizationsDelegates: [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: [Locale('ar'), Locale('en')],
        home: RequestPrivateEventScreen(vendorId: 'demo', offerId: 'pack'),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('person package review shows 90.50 and total 724 for 8 guests', (tester) async {
    await _pump(tester, _BookingApi(9050, 'شخص', 8));
    expect(find.text('السعر: 90.50 ر.س · شخص'), findsOneWidget);
    expect(find.text('الإجمالي قبل الرسوم: 724 ر.س'), findsOneWidget);
  });

  testWidgets('independent total package review keeps the package amount', (tester) async {
    await _pump(tester, _BookingApi(150000, 'باقة', 10));
    expect(find.text('السعر: 1500 ر.س · باقة'), findsOneWidget);
    expect(find.text('الإجمالي قبل الرسوم: 1500 ر.س'), findsOneWidget);
  });
}
