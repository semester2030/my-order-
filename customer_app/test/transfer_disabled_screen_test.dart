import 'package:customer_app/core/config/app_features.dart';
import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/vendors/domain/repositories/vendors_repo.dart';
import 'package:customer_app/modules/vendors/presentation/screens/chef_booking_request_detail_screen.dart';
import 'package:customer_app/modules/vendors/presentation/screens/home_cooking_request_detail_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api extends Fake implements ApiClient {
  _Api({required this.stcEnabled, required this.serviceEnabled});
  final bool stcEnabled;
  final bool serviceEnabled;

  @override
  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? queryParameters, Options? options, CancelToken? cancelToken}) async {
    return Response<T>(
      requestOptions: RequestOptions(path: path),
      data: {
        'stcBankMobileTransferEnabled': stcEnabled,
        'servicePaymentEnabled': serviceEnabled,
      } as T,
    );
  }
}

class _Repo extends Fake implements VendorsRepository {
  _Repo(this.row);
  Map<String, dynamic> row;
  String? lastMethod;

  @override
  Future<Map<String, dynamic>> getMyHomeCookingRequestById(String requestId) async => row;

  @override
  Future<Map<String, dynamic>> getMyChefBookingRequestById(String requestId) async => row;

  @override
  Future<void> declareHomeCookingPayment(
    String requestId, {
    required String paymentMethod,
    String? paymentReference,
    String? notes,
  }) async {
    lastMethod = paymentMethod;
    row = {
      ...row,
      'status': 'payment_pending',
      'paymentMethod': paymentMethod,
      'paymentVerifiedAt': null,
    };
  }
}

Map<String, dynamic> _quoted(String id) => {
      'id': id,
      'status': 'quoted',
      'quotedAmount': 220,
      'vendor': {'name': 'مطبخ اختبار'},
      'scheduledDate': '2026-12-30',
      'scheduledTime': '21:00',
    };

Future<void> _pump(
  WidgetTester tester, {
  required Widget home,
  required _Api api,
  required _Repo repo,
}) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(api),
        vendorsRepositoryProvider.overrideWithValue(repo),
      ],
      child: MaterialApp(
        locale: const Locale('ar'),
        localizationsDelegates: const [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: const [Locale('ar'), Locale('en')],
        home: home,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  tearDown(() {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
  });

  testWidgets('quoted home cooking hides transfer and keeps cash when STC is disabled', (tester) async {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    final repo = _Repo(_quoted('hc-1'));
    await _pump(
      tester,
      home: const HomeCookingRequestDetailScreen(requestId: 'hc-1'),
      api: _Api(stcEnabled: false, serviceEnabled: true),
      repo: repo,
    );
    expect(find.text('تم التحويل'), findsNothing);
    expect(find.textContaining('متوقف'), findsOneWidget);
    expect(find.text('دفع نقداً (كاش)'), findsOneWidget);
    await tester.tap(find.text('دفع نقداً (كاش)'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'دفع نقداً (كاش)'));
    await tester.pumpAndSettle();
    expect(repo.lastMethod, 'cash');
    expect(repo.row['status'], 'payment_pending');
    expect(repo.row['paymentVerifiedAt'], isNull);
  });

  testWidgets('quoted chef booking hides transfer and keeps cash when STC is disabled', (tester) async {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    final repo = _Repo(_quoted('bk-1'));
    await _pump(
      tester,
      home: const ChefBookingRequestDetailScreen(requestId: 'bk-1'),
      api: _Api(stcEnabled: false, serviceEnabled: true),
      repo: repo,
    );
    expect(find.text('تم التحويل'), findsNothing);
    expect(find.textContaining('متوقف'), findsOneWidget);
    expect(find.text('دفع نقداً (كاش)'), findsOneWidget);
    await tester.tap(find.text('دفع نقداً (كاش)'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'دفع نقداً (كاش)'));
    await tester.pumpAndSettle();
    expect(repo.lastMethod, 'cash');
    expect(repo.row['status'], 'payment_pending');
  });

  testWidgets('quoted chef booking hides cash when the kitchen does not offer it', (tester) async {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    await _pump(
      tester,
      home: const ChefBookingRequestDetailScreen(requestId: 'bk-2'),
      api: _Api(stcEnabled: true, serviceEnabled: true),
      repo: _Repo({..._quoted('bk-2'), 'cashPaymentAvailable': false}),
    );
    expect(find.text('دفع نقداً (كاش)'), findsNothing);
  });

  testWidgets('quoted screens keep transfer and cash when STC is enabled', (tester) async {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    await _pump(
      tester,
      home: const HomeCookingRequestDetailScreen(requestId: 'hc-2'),
      api: _Api(stcEnabled: true, serviceEnabled: true),
      repo: _Repo(_quoted('hc-2')),
    );
    expect(find.text('تم التحويل'), findsOneWidget);
    expect(find.text('دفع نقداً (كاش)'), findsOneWidget);
  });

  testWidgets('quoted screens hide cash when service payment is disabled', (tester) async {
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    await _pump(
      tester,
      home: const HomeCookingRequestDetailScreen(requestId: 'hc-3'),
      api: _Api(stcEnabled: true, serviceEnabled: false),
      repo: _Repo(_quoted('hc-3')),
    );
    expect(find.text('دفع نقداً (كاش)'), findsNothing);
    expect(find.text('تم التحويل'), findsNothing);
  });
}
