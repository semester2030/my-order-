import 'dart:ui' as ui;

import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/modules/kitchen_experience/presentation/screens/kitchen_scene_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _KitchenApi extends Fake implements ApiClient {
  _KitchenApi(this.photos);

  final List<String> photos;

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
            'key': 'mains',
            'nameAr': 'الرئيسية',
            'offers': [
              {
                'id': 'kabsa',
                'name': 'كبسة لحم',
                'circleKey': 'mains',
                'offerKind': 'sale',
                'action': 'add_to_cart',
                'isAvailable': true,
                'priceHalalas': 14000,
                'image': photos.first,
                // Some earlier records included the cover in galleryImages.
                'galleryImages': photos,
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
  testWidgets('RTL gallery restores the active photograph and selected dish',
      (tester) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final photos = List.generate(10, (i) => 'https://gallery.example/$i.jpg');
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawColor(Colors.orange, BlendMode.src);
    final picture = recorder.endRecording();
    final image = picture.toImageSync(2, 2);
    picture.dispose();
    for (final url in photos) {
      PaintingBinding.instance.imageCache.putIfAbsent(
        NetworkImage(url),
        () => OneFrameImageStreamCompleter(
          SynchronousFuture(ImageInfo(image: image.clone())),
        ),
      );
    }
    image.dispose();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_KitchenApi(photos))],
        child: MaterialApp(
          builder: (context, child) =>
              Directionality(textDirection: TextDirection.rtl, child: child!),
          home: const KitchenSceneScreen(vendorId: 'demo'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final dish = find.byKey(const ValueKey('dish-id:kabsa'));
    await tester.tap(dish);
    await tester.pumpAndSettle();

    final pages = find.byKey(const ValueKey('scene-media-pages'));
    final indicator = find.byKey(const ValueKey('dish-photo-indicator'));
    String? photoLabel() => tester.widget<Semantics>(indicator).properties.label;
    expect(photoLabel(), 'الصورة 1 من 10');
    final surface = tester.getRect(pages);
    final y = surface.top + surface.height * 0.28;
    await tester.dragFrom(Offset(surface.left + 35, y), const Offset(290, 0));
    await tester.pumpAndSettle();
    expect(photoLabel(), 'الصورة 2 من 10');

    await tester.tap(find.byTooltip('صور الطبق'));
    await tester.pumpAndSettle();
    final viewer = find.byKey(const ValueKey('viewer-media-pages'));
    final viewerRect = tester.getRect(viewer);
    await tester.dragFrom(
      Offset(viewerRect.left + 35, viewerRect.center.dy),
      const Offset(290, 0),
    );
    await tester.pumpAndSettle();
    expect(photoLabel(), 'الصورة 3 من 10');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(photoLabel(), 'الصورة 3 من 10');
    expect(tester.widget<Semantics>(dish).properties.selected, isTrue);
    await tester.dragFrom(Offset(surface.right - 35, y), const Offset(-290, 0));
    await tester.pumpAndSettle();
    expect(photoLabel(), 'الصورة 2 من 10');
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
