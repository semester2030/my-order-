import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/categories/presentation/widgets/kitchen_directory_sheet.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _DirectoryApi extends Fake implements ApiClient {
  @override
  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    if (path.startsWith('/kitchen-experience/directory/')) {
      throw DioException(
        requestOptions: RequestOptions(path: path),
        type: DioExceptionType.badResponse,
        response: Response(
          requestOptions: RequestOptions(path: path),
          statusCode: 404,
          data: {'message': 'Cannot GET'},
        ),
      );
    }
    if (path == '/feed/browse') {
      return Response<T>(
        requestOptions: RequestOptions(path: path),
        data: {
          'items': [
            {
              'vendor': {
                'id': '11111111-1111-4111-8111-111111111111',
                'name': 'مطبخ اختبار المرحلة',
                'city': 'الرياض',
                'isAcceptingOrders': true,
              }
            }
          ]
        } as T,
      );
    }
    throw StateError('Unexpected path $path');
  }
}

void main() {
  test('kitchen deep link keeps the kitchen slug path', () {
    final uri = Uri.parse('matbakhbeit://app/k/phase01-kitchen-c');
    expect(uri.scheme, 'matbakhbeit');
    expect(uri.host, 'app');
    expect(uri.path, '/k/phase01-kitchen-c');
  });

  testWidgets('missing directory route falls back to category browse', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_DirectoryApi())],
        child: MaterialApp(
          locale: const Locale('ar'),
          localizationsDelegates: const [
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
            AppLocalizations.delegate,
          ],
          supportedLocales: const [Locale('ar'), Locale('en')],
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () => openKitchenDirectory(context, category: 'home_cooking'),
              child: const Text('افتح الدليل'),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('افتح الدليل'));
    await tester.pumpAndSettle();
    expect(find.text('مطبخ اختبار المرحلة'), findsOneWidget);
    expect(find.text('تعذّر تحميل المطابخ.'), findsNothing);
  });
}
