import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/modules/kitchen_experience/presentation/screens/kitchen_workspace_screen.dart';

class _WorkspaceAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final path = options.path;
    Map<String, dynamic> body;
    if (path.contains('/kitchen-experience/vendor/workspace')) {
      body = {
        'enabled': true,
        'vendorId': '11111111-1111-4111-8111-111111111111',
        'providerCategory': 'home_cooking',
        'registrationStatus': 'approved',
        'circles': [
          {'key': 'mains', 'nameAr': 'الرئيسية'},
        ],
        'offers': [
          {
            'id': 'offer-kabsa',
            'name': 'كبسة اختبار',
            'offerKind': 'sale',
            'circleKey': 'mains',
            'saleUnit': 'حصة',
            'priceHalalas': 14000,
            'isAvailable': true,
            'profilePromo': false,
          },
        ],
      };
    } else {
      body = {
        'enabled': true,
        'circles': [
          {
            'key': 'mains',
            'nameAr': 'الرئيسية',
            'offers': [
              {'name': 'كبسة اختبار', 'actionLabel': 'أضف للسلة'},
            ],
          },
        ],
      };
    }
    return ResponseBody.fromString(
      jsonEncode(body),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('chef kitchen workspace shows published offer from the journey', (tester) async {
    final dio = Dio()..httpClientAdapter = _WorkspaceAdapter();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(dio)],
        child: const MaterialApp(
          home: KitchenWorkspaceScreen(),
        ),
      ),
    );

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('مشهد المطبخ'), findsOneWidget);
    expect(find.text('تجربة المشهد مفعّلة لهذا المطبخ'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, -600));
    await tester.pumpAndSettle();
    expect(find.text('كبسة اختبار', skipOffstage: false), findsWidgets);
    expect(find.textContaining('أضف للسلة', skipOffstage: false), findsWidgets);
  });
}
