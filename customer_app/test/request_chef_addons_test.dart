import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/vendors/presentation/screens/request_chef_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _ChefApi extends Fake implements ApiClient {
  _ChefApi(this.addOns);

  final Object? addOns;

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
        'name': 'مطبخ الذبائح',
        'rating': 0,
        'rating_count': 0,
        'type': 'popular',
        'address': 'حي الاختبار',
        'phone_number': '0500000000',
        'is_active': true,
        'is_accepting_orders': true,
        'provider_category': 'popular_cooking',
        'popular_cooking_add_ons': addOns,
      };
    } else if (path == '/menu/vendor/demo') {
      data = [];
    } else if (path == '/addresses') {
      data = [];
    } else if (path.startsWith('/kitchen-experience/vendors/')) {
      data = {'enabled': false};
    } else {
      throw StateError('Unexpected path $path');
    }
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: data as T,
    );
  }
}

Future<void> _pump(WidgetTester tester, Object? addOns) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [apiClientProvider.overrideWithValue(_ChefApi(addOns))],
      child: const MaterialApp(
        locale: Locale('ar'),
        localizationsDelegates: [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: [Locale('ar'), Locale('en')],
        home: RequestChefScreen(vendorId: 'demo'),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('cleared add-ons hide the side-order picker', (tester) async {
    await _pump(tester, []);
    expect(find.text('جريش'), findsNothing);
    expect(find.text('قرصان'), findsNothing);
    expect(find.textContaining('طلبات جانبية'), findsNothing);
  });

  testWidgets('never-configured add-ons keep the legacy fallback', (tester) async {
    await _pump(tester, null);
    expect(find.text('جريش'), findsOneWidget);
    expect(find.text('قرصان'), findsOneWidget);
  });

  testWidgets('one restored add-on shows only that item and its price', (tester) async {
    await _pump(tester, [
      {'name': 'جريش', 'price': 45.5},
    ]);
    expect(find.textContaining('45.50 ر.س'), findsOneWidget);
    expect(find.text('قرصان'), findsNothing);
    expect(find.text('إدامات'), findsNothing);
  });
}
