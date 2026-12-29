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
        'name': 'المطبخ',
        'circles': [
          {
            'key': 'buffets',
            'nameAr': 'بوفيه',
            'offers': [
              {
                'id': 'pack-a',
                'eventOfferId': 'pack-a',
                'name': 'باقة أ',
                'circleKey': 'buffets',
                'action': 'book',
                'actionLabel': 'احجز',
                'bookingTarget': 'private_event',
                'isAvailable': true,
                'priceHalalas': 8000,
                'image': 'https://cdn.example/a.jpg',
              },
              {
                'id': 'pack-c',
                'eventOfferId': 'pack-c',
                'name': 'باقة بلا صور',
                'circleKey': 'buffets',
                'action': 'book',
                'bookingTarget': 'private_event',
                'isAvailable': false,
                'mediaMissing': true,
                'mediaLabel': 'لا توجد صور لهذه الباقة',
              },
            ],
          },
          {
            'key': 'services',
            'nameAr': 'خدمات',
            'offers': [
              {
                'id': 'pack-a',
                'eventOfferId': 'pack-a',
                'name': 'باقة أ',
                'circleKey': 'buffets',
                'action': 'book',
                'actionLabel': 'احجز',
                'bookingTarget': 'private_event',
                'isAvailable': true,
                'priceHalalas': 8000,
              },
            ],
          },
        ],
      };
    } else {
      throw StateError('Unexpected path $path');
    }
    return Response<T>(requestOptions: RequestOptions(path: path), data: data as T);
  }
}

void main() {
  testWidgets('All tab shows each buffet package once and matches booking state', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_SceneApi())],
        child: const MaterialApp(home: KitchenSceneScreen(vendorId: 'demo')),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('dish-id:pack-a')), findsOneWidget);
    expect(find.byKey(const ValueKey('dish-id:pack-c')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('dish-id:pack-c')));
    await tester.pumpAndSettle();
    expect(find.text('لا توجد صور لهذه الباقة'), findsOneWidget);
    expect(find.text('غير متاح'), findsOneWidget);
    final book = tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'غير متاح'));
    expect(book.onPressed, isNull);
  });
}
