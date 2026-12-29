import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/modules/event_offers/presentation/screens/add_event_offer_screen.dart';
import 'package:vendor_app/modules/event_offers/presentation/screens/edit_event_offer_screen.dart';
import 'package:vendor_app/modules/profile/presentation/screens/edit_profile_screen.dart';

class ChefApiAdapter implements HttpClientAdapter {
  ChefApiAdapter({
    required this.profile,
    List<Map<String, dynamic>>? offers,
  }) : offers = offers ?? <Map<String, dynamic>>[];

  Map<String, dynamic> profile;
  final List<Map<String, dynamic>> offers;
  Map<String, dynamic>? lastProfilePut;
  Map<String, dynamic>? lastOfferPost;
  Map<String, dynamic>? lastOfferPut;
  int offerWrites = 0;

  Future<Map<String, dynamic>?> _body(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
  ) async {
    if (options.data is Map) {
      return Map<String, dynamic>.from(options.data as Map);
    }
    if (requestStream == null) return null;
    final chunks = <int>[];
    await for (final chunk in requestStream) {
      chunks.addAll(chunk);
    }
    if (chunks.isEmpty) return null;
    return jsonDecode(utf8.decode(chunks)) as Map<String, dynamic>;
  }

  ResponseBody _json(Object body, [int status = 200]) {
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final path = options.path;
    final method = options.method.toUpperCase();
    if (path.contains('/vendors/profile') && method == 'GET') {
      return _json(profile);
    }
    if (path.contains('/vendors/profile') && method == 'PUT') {
      final body = await _body(options, requestStream) ?? <String, dynamic>{};
      lastProfilePut = body;
      profile = {
        ...profile,
        ...body,
        if (!body.containsKey('popularCookingAddOns'))
          'popularCookingAddOns': profile['popularCookingAddOns'],
      };
      return _json(profile);
    }
    if (path.contains('/vendors/event-offers') && method == 'GET') {
      return _json(offers);
    }
    if (path.endsWith('/vendors/event-offers') && method == 'POST') {
      final body = await _body(options, requestStream) ?? <String, dynamic>{};
      lastOfferPost = body;
      offerWrites += 1;
      final created = {
        'id': 'offer-${offers.length + 1}',
        ...body,
      };
      offers.add(created);
      return _json(created);
    }
    if (path.contains('/vendors/event-offers/') && method == 'PUT') {
      final body = await _body(options, requestStream) ?? <String, dynamic>{};
      lastOfferPut = body;
      offerWrites += 1;
      final id = path.split('/').last;
      final index = offers.indexWhere((offer) => offer['id'] == id);
      final updated = {
        if (index >= 0) ...offers[index],
        ...body,
        'id': id,
      };
      if (index >= 0) {
        offers[index] = updated;
      }
      return _json(updated);
    }
    return _json({'ok': true});
  }

  @override
  void close({bool force = false}) {}
}

Widget chefApp(Dio dio, Widget home) {
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, _) => Scaffold(
          body: TextButton(
            onPressed: () => context.push('/form'),
            child: const Text('افتح النموذج'),
          ),
        ),
      ),
      GoRoute(
        path: '/form',
        builder: (_, __) => home,
      ),
    ],
  );
  return ProviderScope(
    overrides: [apiClientProvider.overrideWithValue(dio)],
    child: MaterialApp.router(
      locale: const Locale('ar'),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: router,
    ),
  );
}

Map<String, dynamic> popularProfile({
  required Object? addOns,
  String city = 'الرياض',
}) {
  return {
    'id': 'vendor-popular',
    'name': 'مطبخ ذبائح قديم',
    'email': 'chef-popular@example.test',
    'phoneNumber': '0500000000',
    'address': 'حي الاختبار',
    'city': city,
    'providerCategory': 'popular_cooking',
    'popularCookingAddOns': addOns,
    'isActive': true,
    'isAcceptingOrders': true,
    'registrationStatus': 'approved',
  };
}

Future<void> pumpForm(WidgetTester tester, Dio dio, Widget home) async {
  await tester.binding.setSurfaceSize(const Size(430, 1200));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(chefApp(dio, home));
  await tester.pumpAndSettle();
  await tester.tap(find.text('افتح النموذج'));
  await tester.pumpAndSettle();
}

Future<void> closeOfferMedia(WidgetTester tester) async {
  final back = find.byType(BackButton);
  if (back.evaluate().isNotEmpty) {
    await tester.tap(back);
    await tester.pumpAndSettle();
  }
}

Future<void> saveForm(WidgetTester tester) async {
  await tester.ensureVisible(find.text('حفظ'));
  await tester.tap(find.text('حفظ'));
  await tester.pumpAndSettle();
}

Finder fieldByLabel(String label) {
  return find.byWidgetPredicate(
    (widget) =>
        widget is TextField &&
        widget.decoration?.labelText == label,
  );
}

void main() {
  testWidgets('city-only save keeps never-configured add-ons unset', (tester) async {
    final adapter = ChefApiAdapter(profile: popularProfile(addOns: null));
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('إضافات طبخ الذبائح'), findsOneWidget);
    await tester.enterText(fieldByLabel('المدينة'), 'جدة');
    await saveForm(tester);

    expect(adapter.lastProfilePut, isNotNull);
    expect(adapter.lastProfilePut!.containsKey('popularCookingAddOns'), isFalse);
    expect(adapter.profile['popularCookingAddOns'], isNull);
    expect(adapter.profile['city'], 'جدة');

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('جدة'), findsOneWidget);
    expect(find.text('جريش'), findsNothing);
    expect(adapter.profile['popularCookingAddOns'], isNull);
  });

  testWidgets('city-only save keeps an explicit empty add-on list', (tester) async {
    final adapter = ChefApiAdapter(profile: popularProfile(addOns: <dynamic>[]));
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const EditProfileScreen());
    await tester.enterText(fieldByLabel('المدينة'), 'الدمام');
    await saveForm(tester);

    expect(adapter.profile['city'], 'الدمام');
    expect(adapter.profile['popularCookingAddOns'], isEmpty);

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('الدمام'), findsOneWidget);
    expect(adapter.profile['popularCookingAddOns'], isEmpty);
  });

  testWidgets('explicit delete then add جريش 45.50 saves full rows', (tester) async {
    final adapter = ChefApiAdapter(
      profile: popularProfile(
        addOns: [
          {'name': 'قرصان', 'price': 30},
        ],
      ),
    );
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('قرصان'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.delete_outline));
    await tester.pumpAndSettle();
    await saveForm(tester);

    expect(adapter.lastProfilePut?['popularCookingAddOns'], isEmpty);
    expect(adapter.profile['popularCookingAddOns'], isEmpty);

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('قرصان'), findsNothing);
    await tester.tap(find.text('إضافة صف'));
    await tester.pumpAndSettle();
    await tester.enterText(fieldByLabel('اسم الإضافة'), 'جريش');
    await tester.enterText(fieldByLabel('السعر'), '٤٥٫٥٠');
    await saveForm(tester);

    final saved = adapter.profile['popularCookingAddOns'] as List<dynamic>;
    expect(saved, hasLength(1));
    expect(saved.first['name'], 'جريش');
    expect(saved.first['price'], 45.5);

    await pumpForm(tester, dio, const EditProfileScreen());
    expect(find.text('جريش'), findsOneWidget);
    expect(find.text('45.5'), findsOneWidget);
  });

  testWidgets('invalid package price stays editable and is not saved as quote', (tester) async {
    final adapter = ChefApiAdapter(profile: popularProfile(addOns: null), offers: []);
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const AddEventOfferScreen());
    await tester.enterText(fieldByLabel('السعر للفرد (ر.س) — اختياري'), 'سعر');
    await tester.pumpAndSettle();
    expect(find.textContaining('صحّح السعر'), findsOneWidget);
    await saveForm(tester);

    expect(find.text('أدخل سعراً صالحاً'), findsOneWidget);
    expect(find.text('سعر'), findsOneWidget);
    expect(adapter.lastOfferPost, isNull);
    expect(adapter.offerWrites, 0);
  });

  testWidgets('Arabic package price and empty optional field keep chef pricing', (tester) async {
    final adapter = ChefApiAdapter(profile: popularProfile(addOns: null), offers: []);
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const AddEventOfferScreen());
    await tester.enterText(fieldByLabel('السعر للفرد (ر.س) — اختياري'), '٩٠٫٥٠');
    await tester.pumpAndSettle();
    expect(find.textContaining('سعر للشخص'), findsOneWidget);
    await saveForm(tester);
    expect(adapter.lastOfferPost?['pricePerPerson'], 90.5);
    expect(adapter.lastOfferPost?['priceTotal'], isNull);
    await closeOfferMedia(tester);

    adapter.lastOfferPost = null;
    await pumpForm(tester, dio, const AddEventOfferScreen());
    expect(find.textContaining('يُطلب عرض سعر'), findsOneWidget);
    await saveForm(tester);
    expect(adapter.lastOfferPost?['pricePerPerson'], isNull);
    expect(adapter.lastOfferPost?['priceTotal'], isNull);
    await closeOfferMedia(tester);

    adapter.lastOfferPost = null;
    await pumpForm(tester, dio, const AddEventOfferScreen());
    await tester.enterText(fieldByLabel('السعر للفرد (ر.س) — اختياري'), '90.50');
    await tester.enterText(fieldByLabel('السعر الإجمالي (ر.س) — اختياري'), '1500');
    await tester.pumpAndSettle();
    expect(find.textContaining('السعر الإجمالي يتقدم'), findsOneWidget);
    await saveForm(tester);
    expect(adapter.lastOfferPost?['pricePerPerson'], 90.5);
    expect(adapter.lastOfferPost?['priceTotal'], 1500);
  });

  testWidgets('edit keeps previous price when typed value is invalid', (tester) async {
    final adapter = ChefApiAdapter(
      profile: popularProfile(addOns: null),
      offers: [
        {
          'id': 'offer-edit',
          'serviceType': 'buffet',
          'eventType': 'wedding',
          'title': 'باقة قائمة',
          'pricePerPerson': 90.5,
          'priceTotal': null,
          'minGuests': 8,
          'isActive': true,
        },
      ],
    );
    final dio = Dio()..httpClientAdapter = adapter;

    await pumpForm(tester, dio, const EditEventOfferScreen(offerId: 'offer-edit'));
    expect(find.text('90.5'), findsOneWidget);
    await tester.enterText(fieldByLabel('السعر للفرد (ر.س) — اختياري'), 'سعر');
    await saveForm(tester);

    expect(find.text('أدخل سعراً صالحاً'), findsOneWidget);
    expect(find.text('سعر'), findsOneWidget);
    expect(adapter.lastOfferPut, isNull);
    expect(adapter.offers.first['pricePerPerson'], 90.5);
  });
}
