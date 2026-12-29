import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../di/providers.dart';

const kitchenCategoryHeader = 'x-kitchen-category';

const multiCategoryLabels = <String, String>{
  'home_cooking': 'الطبخ المنزلي',
  'popular_cooking': 'طبخ الذبائح',
  'grilling': 'الشواء الخارجي',
  'private_events': 'الولائم والمناسبات',
};

String multiCategoryLabel(String? category) => multiCategoryLabels[category] ?? category ?? '';

/// الفئة المثبّتة على هذه الحاوية. null للحسابات العادية وللحاوية الأساسية.
final scopedCategoryProvider = Provider<String?>((ref) => null);

String scopedLocation(String location, String? category, {String? id}) {
  if (category == null && id == null) return location;
  final uri = Uri.parse(location);
  return uri.replace(queryParameters: {
    ...uri.queryParameters,
    if (category != null) 'category': category,
    if (id != null) 'id': id,
  }).toString();
}

Future<T?> pushScoped<T>(BuildContext context, WidgetRef ref, String location) =>
    context.push<T>(scopedLocation(location, ref.read(scopedCategoryProvider)));

/// يُبقي الحاوية نفسها عند فتح صفحة عبر Navigator.
Widget keepScope(BuildContext context, Widget child) {
  final container = ProviderScope.containerOf(context, listen: false);
  if (container.read(scopedCategoryProvider) == null) return child;
  return UncontrolledProviderScope(container: container, child: child);
}

/// حاوية مستقلة لكل فئة، فكل شاشة وكل طلب جارٍ يبقى مربوطًا بفئته.
class CategoryScopes {
  CategoryScopes(this._root, this._storage);

  final Dio _root;
  final Override _storage;
  final _containers = <String, ProviderContainer>{};

  ProviderContainer of(String category) => _containers.putIfAbsent(category, () {
        final dio = _root.clone(
          options: _root.options.copyWith(
            headers: {..._root.options.headers, kitchenCategoryHeader: category},
          ),
        );
        dio.interceptors.insert(0, InterceptorsWrapper(onRequest: (options, handler) {
          final data = options.data;
          // داخل الفئة لا يُحفظ من الملف إلا إعدادات الفئة نفسها.
          if (options.method == 'PUT' && options.path == '/vendors/profile' && data is Map) {
            options.data = {
              if (data.containsKey('popularCookingAddOns')) 'popularCookingAddOns': data['popularCookingAddOns'],
            };
          }
          handler.next(options);
        }));
        return ProviderContainer(overrides: [
          _storage,
          apiClientProvider.overrideWithValue(dio),
          scopedCategoryProvider.overrideWithValue(category),
        ]);
      });

  void dispose() {
    for (final container in _containers.values) {
      container.dispose();
    }
    _containers.clear();
  }
}

final categoryScopesProvider = Provider<CategoryScopes>((ref) {
  final scopes = CategoryScopes(
    ref.watch(apiClientProvider),
    secureStorageProvider.overrideWithValue(ref.watch(secureStorageProvider)),
  );
  ref.onDispose(scopes.dispose);
  return scopes;
});

class CategoryScope extends ConsumerWidget {
  const CategoryScope({super.key, required this.category, required this.child});

  final String? category;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = category;
    if (value == null || value.isEmpty) return child;
    return UncontrolledProviderScope(
      key: ValueKey(value),
      container: ref.watch(categoryScopesProvider).of(value),
      child: child,
    );
  }
}
