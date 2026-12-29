import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/core/network/category_scope.dart';
import 'package:vendor_app/modules/kitchen_experience/presentation/screens/kitchen_workspace_screen.dart';
import 'package:vendor_app/modules/multi_category/multi_category_data.dart';
import 'package:vendor_app/modules/multi_category/multi_category_screens.dart';

final access = MultiCategoryAccess.fromJson({
  'enabled': true,
  'name': 'مطبخ البيت',
  'categories': [
    for (final c in multiCategoryLabels.keys) {'category': c, 'vendorId': 'v-$c', 'available': c != 'popular_cooking'},
  ],
});

void main() {
  late List<RequestOptions> calls;
  late Dio dio;

  setUp(() {
    calls = [];
    dio = Dio(BaseOptions(baseUrl: 'https://kitchen.test'));
    dio.interceptors.add(InterceptorsWrapper(onRequest: (r, h) {
      calls.add(r);
      final cat = r.headers[kitchenCategoryHeader];
      Object data = <String, dynamic>{};
      if (r.path.contains('menu-offering-terms')) {
        data = {'requiredVersion': '1', 'acceptedVersion': '1', 'isCurrent': true};
      } else if (r.path.contains('onboarding/status')) {
        data = {'emailVerified': true, 'legalAccepted': true, 'requiredLegalDocumentVersion': '1', 'registrationStatus': 'approved', 'vendorId': 'v'};
      } else if (r.path.endsWith('/workspace')) {
        data = {
          'enabled': true, 'canEdit': true, 'vendorId': 'v-$cat', 'providerCategory': cat,
          'circles': [{'key': 'packages', 'nameAr': 'باقات الشواء', 'published': true}],
        };
      } else if (r.path.endsWith('/vendor/offers')) {
        data = {'id': 'new-offer', 'name': 'شواء'};
      } else if (r.path.endsWith('/inbox')) {
        data = {'items': [
          {'id': 'o1', 'kind': 'order', 'category': 'home_cooking', 'title': 'كبسة', 'status': 'pending', 'amount': 90},
          {'id': 'b1', 'kind': 'chef_booking', 'category': 'grilling', 'title': 'شواء', 'status': 'quoted'},
        ]};
      }
      h.resolve(Response(requestOptions: r, statusCode: 200, data: data));
    }));
  });

  Future<void> pump(WidgetTester tester, Widget home) async {
    tester.view.physicalSize = const Size(600, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final router = GoRouter(routes: [
      GoRoute(path: '/', builder: (_, __) => home),
      GoRoute(path: '/kitchen-workspace', builder: (_, s) => CategoryScope(
        category: s.uri.queryParameters['category'],
        child: KitchenWorkspaceScreen(startAdding: s.uri.queryParameters['add'] == '1'),
      )),
      GoRoute(path: '/chef-booking-requests', builder: (_, s) => Text(s.uri.toString())),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [apiClientProvider.overrideWithValue(dio)],
      child: MaterialApp.router(
        locale: const Locale('ar'),
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: const [AppLocalizations.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        routerConfig: router,
      ),
    ));
    await tester.pumpAndSettle();
  }

  test('ordinary accounts get no multi-category access', () {
    expect(MultiCategoryAccess.fromJson({'enabled': false, 'categories': []}).enabled, isFalse);
    expect(scopedLocation('/event-offers', null), '/event-offers');
  });

  testWidgets('adding asks for a category and saves inside it', (tester) async {
    await pump(tester, MultiCategoryHubScreen(access: access));
    await tester.tap(find.text('إضافة صنف أو خدمة'));
    await tester.pumpAndSettle();
    expect(find.text('اختر الفئة'), findsOneWidget);
    await tester.tap(find.text('الشواء الخارجي').last);
    await tester.pumpAndSettle();
    expect(find.text('باقات الشواء'), findsWidgets);
    await tester.enterText(find.widgetWithText(TextField, 'اسم العرض'), 'شواء');
    await tester.tap(find.text('حفظ العرض وإضافة الوسائط'));
    await tester.pumpAndSettle();
    final save = calls.firstWhere((c) => c.path.endsWith('/vendor/offers'));
    expect(save.headers[kitchenCategoryHeader], 'grilling');
    expect((save.data as Map)['category'], 'grilling');
    expect((save.data as Map)['saleUnit'], 'باقة');
    final editor = tester.element(find.byType(Scaffold).last);
    expect(ProviderScope.containerOf(editor).read(scopedCategoryProvider), 'grilling');
    expect(dio.options.headers[kitchenCategoryHeader], isNull);
  });

  testWidgets('inbox shows category and kind and opens the original screen', (tester) async {
    await pump(tester, const MultiCategoryInboxScreen());
    expect(find.textContaining('الطبخ المنزلي · طلب بيع'), findsOneWidget);
    await tester.tap(find.textContaining('الشواء الخارجي · حجز شيف'));
    await tester.pumpAndSettle();
    expect(find.text('/chef-booking-requests?category=grilling&id=b1'), findsOneWidget);
  });
}
