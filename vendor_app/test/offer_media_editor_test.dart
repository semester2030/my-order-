import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/modules/kitchen_experience/presentation/screens/offer_media_editor_screen.dart';

Future<void> openEditor(WidgetTester tester, List<String> photos,
    void Function(RequestOptions) onRequest) async {
  final dio = Dio(BaseOptions(baseUrl: 'https://kitchen.test'));
  dio.interceptors.add(InterceptorsWrapper(onRequest: (request, handler) {
    onRequest(request);
    handler.resolve(Response(requestOptions: request, statusCode: 200, data: {}));
  }));
  addTearDown(() => dio.close(force: true));
  await tester.pumpWidget(ProviderScope(
    overrides: [apiClientProvider.overrideWithValue(dio)],
    child: MaterialApp(
      home: Scaffold(body: Builder(builder: (context) {
        return TextButton(
          child: const Text('فتح'),
          onPressed: () => Navigator.of(context).push(MaterialPageRoute<bool>(
            builder: (_) => OfferMediaEditorScreen(offer: {
              'id': 'meal',
              'name': 'الطبق',
              'image': photos.isEmpty ? null : photos.first,
              // Earlier releases repeated the cover in galleryImages.
              'galleryImages': photos,
            }),
          )),
        );
      })),
    ),
  ));
  await tester.tap(find.text('فتح'));
  await tester.pumpAndSettle();
}

Future<void> chooseAction(WidgetTester tester, int photo, String action) async {
  await tester.tap(find.byTooltip('خيارات الصورة $photo'));
  await tester.pumpAndSettle();
  await tester.tap(find.text(action));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('ten unique photos including the cover use all available slots', (tester) async {
    tester.view.physicalSize = const Size(480, 1500);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final photos = List.generate(10, (index) => 'https://kitchen.test/$index.jpg');
    await openEditor(tester, photos, (_) => fail('This edit was not saved'));
    expect(find.text('صور الطبق · 10/10'), findsOneWidget);
    OutlinedButton addButton() => tester.widget<OutlinedButton>(
      find.ancestor(
        of: find.text('إضافة صور'),
        matching: find.byWidgetPredicate((widget) => widget is OutlinedButton),
      ),
    );
    expect(addButton().onPressed, isNull);
    await chooseAction(tester, 1, 'إزالة الصورة');
    expect(find.text('صور الطبق · 9/10'), findsOneWidget);
    expect(addButton().onPressed, isNotNull);
  });

  testWidgets('moving a server photo makes it the cover in one guarded save', (tester) async {
    final photos = ['https://kitchen.test/one.jpg', 'https://kitchen.test/two.jpg'];
    final requests = <RequestOptions>[];
    await openEditor(tester, photos, requests.add);
    await chooseAction(tester, 2, 'تقديم الصورة');
    await tester.tap(find.text('حفظ الوسائط'));
    await tester.pumpAndSettle();
    final request = requests.single;
    expect(request.path, '/kitchen-experience/vendor/offers/meal/media');
    final data = request.data as FormData;
    final fields = Map.fromEntries(data.fields);
    expect(jsonDecode(fields['photoOrder']!), photos.reversed.toList());
    expect(jsonDecode(fields['expectedPhotos']!), photos);
    expect(data.files, isEmpty);
  });

  testWidgets('removing the last photo sends an explicit empty gallery', (tester) async {
    final photos = ['https://kitchen.test/one.jpg'];
    final requests = <RequestOptions>[];
    await openEditor(tester, photos, requests.add);
    await chooseAction(tester, 1, 'إزالة الصورة');
    await tester.tap(find.text('حفظ الوسائط'));
    await tester.pumpAndSettle();
    final fields = Map.fromEntries((requests.single.data as FormData).fields);
    expect(jsonDecode(fields['photoOrder']!), isEmpty);
    expect(jsonDecode(fields['expectedPhotos']!), photos);
  });
}
