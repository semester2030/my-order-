import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/kitchen_experience/presentation/screens/kitchen_scene_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _SceneApi extends Fake implements ApiClient {
  @override
  Future<Response<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Options? options,
    CancelToken? cancelToken,
  }) async {
    final Object data;
    if (path == '/cart') {
      data = {'items': []};
    } else if (path == '/kitchen-experience/vendors/demo') {
      data = {
        'enabled': true,
        'name': 'مطبخ الولائم',
        'circles': [
          {
            'key': 'buffets',
            'nameAr': 'البوفيهات',
            'offers': [
              {
                'id': 'person-pack',
                'name': 'باقة للشخص',
                'circleKey': 'buffets',
                'offerKind': 'booking',
                'action': 'book',
                'actionLabel': 'احجز',
                'isAvailable': true,
                'priceHalalas': 9050,
                'saleUnit': 'شخص',
                'minGuests': 8,
              },
              {
                'id': 'total-pack',
                'name': 'باقة إجمالية',
                'circleKey': 'buffets',
                'offerKind': 'booking',
                'action': 'book',
                'actionLabel': 'احجز',
                'isAvailable': true,
                'priceHalalas': 150000,
                'saleUnit': 'باقة',
                'minGuests': 10,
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

void main() {
  testWidgets('scene card shows halalas and the package unit', (tester) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_SceneApi())],
        child: const MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: KitchenSceneScreen(vendorId: 'demo'),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('dish-id:person-pack')));
    await tester.pumpAndSettle();
    expect(find.text('90.50 ر.س · شخص'), findsOneWidget);
    expect(find.text('91 ر.س · شخص'), findsNothing);

    await tester.tap(find.byKey(const ValueKey('dish-id:total-pack')));
    await tester.pumpAndSettle();
    expect(find.text('1500 ر.س · باقة'), findsOneWidget);
  });
}
