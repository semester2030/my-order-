import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/vendors/presentation/screens/request_private_event_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _QuoteApi extends Fake implements ApiClient {
  int creates = 0;
  int? lastGuests;
  num? lastAmount;
  int? lastExpectedGuests;
  bool quoteFails = false;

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
      data = [
        {
          'id': 'addr',
          'user_id': 'u1',
          'label': 'المنزل',
          'street_address': 'شارع الاختبار',
          'city': 'الرياض',
          'latitude': 24.7,
          'longitude': 46.7,
          'is_default': true,
          'is_active': true,
          'created_at': '2026-01-01',
          'updated_at': '2026-01-01',
        }
      ];
    } else if (path == '/kitchen-experience/vendors/demo') {
      throw DioException(
        requestOptions: RequestOptions(path: path),
        type: DioExceptionType.badResponse,
        response: Response(
          requestOptions: RequestOptions(path: path),
          statusCode: 500,
          data: {'message': 'تعذّر المشهد'},
        ),
      );
    } else if (path == '/private-event-requests/quote') {
      if (quoteFails) {
        throw DioException(
          requestOptions: RequestOptions(path: path),
          type: DioExceptionType.badResponse,
          response: Response(
            requestOptions: RequestOptions(path: path),
            statusCode: 500,
            data: {'message': 'تعذّرت المعاينة'},
          ),
        );
      }
      final guests = int.tryParse('${queryParameters?['guestsCount'] ?? 8}') ?? 8;
      data = {
        'priceMode': 'priced',
        'quotedAmount': 1500,
        'offerUnit': 'باقة',
        'offerTitle': 'باقة ثابتة',
        'guestsCount': guests,
      };
    } else if (path.startsWith('/private-event-requests/attempt/')) {
      throw DioException(
        requestOptions: RequestOptions(path: path),
        response: Response(
          requestOptions: RequestOptions(path: path),
          statusCode: 404,
          data: {'message': 'لا يوجد حجز لهذا المفتاح'},
        ),
        error: null,
      );
    } else {
      throw StateError('Unexpected path $path');
    }
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: data as T,
    );
  }

  @override
  Future<Response<T>> post<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    creates += 1;
    if (data is Map) {
      lastGuests = data['guestsCount'] as int?;
      lastAmount = data['expectedQuotedAmount'] as num?;
      lastExpectedGuests = data['expectedGuestsCount'] as int?;
    }
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: {'id': 'created-1'} as T,
    );
  }
}

Future<void> _pump(WidgetTester tester, ApiClient api) async {
  SharedPreferences.setMockInitialValues({});
  tester.view.physicalSize = const Size(900, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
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

Future<void> _fillRequired(WidgetTester tester) async {
  await tester.tap(find.text('أخرى'));
  await tester.pumpAndSettle();
  await tester.ensureVisible(find.text('اختر التاريخ'));
  await tester.tap(find.text('اختر التاريخ'));
  await tester.pumpAndSettle();
  await tester.tap(find.text('حسنًا'));
  await tester.pumpAndSettle();
  await tester.ensureVisible(find.text('اختر الوقت'));
  await tester.tap(find.text('اختر الوقت'));
  await tester.pumpAndSettle();
  await tester.tap(find.text('حسنًا'));
  await tester.pumpAndSettle();
  await tester.ensureVisible(find.text('المنزل'));
  await tester.tap(find.text('المنزل'));
  await tester.pumpAndSettle();
}

Future<void> _tapSend(WidgetTester tester) async {
  await tester.ensureVisible(find.text('إرسال الطلب'));
  await tester.tap(find.text('إرسال الطلب'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('failed scene still shows the server amount 1500 before any create', (tester) async {
    final api = _QuoteApi();
    await _pump(tester, api);
    if (find.textContaining('1500').evaluate().isEmpty) {
      debugPrint(tester.allWidgets.whereType<Text>().map((widget) => widget.data).join(' | '));
    }
    expect(find.textContaining('1500'), findsWidgets);
    expect(find.textContaining('باقة'), findsWidgets);
    expect(find.textContaining('العدد'), findsWidgets);
    expect(api.creates, 0);

    await _fillRequired(tester);
    await _tapSend(tester);
    expect(api.creates, 0);
    expect(find.textContaining('1500'), findsWidgets);

    await _tapSend(tester);
    expect(api.creates, 1);
    expect(api.lastAmount, 1500);
    expect(api.lastGuests, 8);
  });

  testWidgets('guest change during preview keeps displayed terms aligned with submit', (tester) async {
    final api = _QuoteApi();
    await _pump(tester, api);
    expect(find.textContaining('1500'), findsWidgets);
    expect(api.creates, 0);

    await tester.tap(find.byIcon(Icons.add_circle_outline).first);
    await tester.pumpAndSettle();
    expect(find.textContaining('العدد: 9'), findsWidgets);
    expect(find.textContaining('1500'), findsWidgets);

    await _fillRequired(tester);
    await _tapSend(tester);
    expect(api.creates, 0);
    await _tapSend(tester);
    expect(api.creates, 1);
    expect(api.lastGuests, 9);
    expect(api.lastExpectedGuests, 9);
    expect(api.lastAmount, 1500);
  });

  testWidgets('untrusted preview blocks create and keeps the form', (tester) async {
    final api = _QuoteApi()..quoteFails = true;
    await _pump(tester, api);
    expect(find.textContaining('تعذّرت معاينة السعر'), findsWidgets);
    expect(find.textContaining('1500'), findsNothing);
    await _fillRequired(tester);
    await _tapSend(tester);
    expect(api.creates, 0);
  });
}
