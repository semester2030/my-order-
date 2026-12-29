import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/network/category_scope.dart';
import 'package:vendor_app/core/routing/route_names.dart';
import 'package:vendor_app/modules/profile/presentation/providers/profile_state.dart';

class CategoryAccess {
  const CategoryAccess({required this.category, required this.vendorId, required this.available});
  final String category;
  final String vendorId;
  final bool available;
}

class MultiCategoryAccess {
  const MultiCategoryAccess({this.enabled = false, this.name, this.categories = const []});
  final bool enabled;
  final String? name;
  final List<CategoryAccess> categories;

  bool canUse(String category) => categories.any((c) => c.category == category && c.available);

  factory MultiCategoryAccess.fromJson(Object? json) {
    if (json is! Map || json['enabled'] != true) return const MultiCategoryAccess();
    final categories = [
      for (final row in (json['categories'] as List? ?? const []))
        if (row is Map && multiCategoryLabels.containsKey(row['category']))
          CategoryAccess(
            category: row['category'] as String,
            vendorId: '${row['vendorId']}',
            available: row['available'] == true,
          ),
    ];
    return MultiCategoryAccess(enabled: categories.isNotEmpty, name: json['name'] as String?, categories: categories);
  }
}

/// آخر معرّف مطبخ معروف، ويبقى ثابتًا أثناء إعادة تحميل الملف.
final currentVendorIdProvider = StateProvider<String?>((ref) {
  ref.listen<ProfileState>(profileNotifierProvider, (_, next) {
    if (next is ProfileLoaded) ref.controller.state = next.profile.id;
  });
  final now = ref.read(profileNotifierProvider);
  return now is ProfileLoaded ? now.profile.id : null;
});

final _accessByVendor = FutureProvider.autoDispose.family<MultiCategoryAccess, String>((ref, vendorId) async {
  try {
    final response = await ref.read(apiClientProvider).get<dynamic>('/vendors/multi-category');
    return MultiCategoryAccess.fromJson(response.data);
  } on DioException {
    return const MultiCategoryAccess();
  }
});

final multiCategoryAccessProvider = Provider.autoDispose<MultiCategoryAccess?>((ref) {
  final id = ref.watch(currentVendorIdProvider);
  if (id == null) return null;
  final access = ref.watch(_accessByVendor(id)).valueOrNull;
  return access?.enabled == true ? access : null;
});

void resetMultiCategorySession(WidgetRef ref) {
  ref.invalidate(categoryScopesProvider);
  ref.invalidate(_accessByVendor);
}

class InboxItem {
  const InboxItem({
    required this.id,
    required this.kind,
    required this.category,
    required this.status,
    this.title,
    this.reference,
    this.customerName,
    this.amount,
    this.createdAt,
  });

  final String id;
  final String kind;
  final String category;
  final String status;
  final String? title;
  final String? reference;
  final String? customerName;
  final num? amount;
  final DateTime? createdAt;

  factory InboxItem.fromJson(Map json) => InboxItem(
        id: '${json['id']}',
        kind: '${json['kind']}',
        category: '${json['category']}',
        status: '${json['status']}',
        title: json['title'] as String?,
        reference: json['reference']?.toString(),
        customerName: json['customerName'] as String?,
        amount: json['amount'] as num?,
        createdAt: DateTime.tryParse('${json['createdAt']}')?.toLocal(),
      );

  String get kindLabel => const {
        'order': 'طلب بيع',
        'home_cooking': 'طلب طبخ منزلي',
        'chef_booking': 'حجز شيف',
        'event': 'حجز مناسبة',
      }[kind] ??
      kind;

  String get statusLabel => const {
        'pending': 'بانتظار ردك',
        'quoted': 'بانتظار موافقة العميل',
        'payment_pending': 'بانتظار تأكيد الدفع',
        'accepted': 'مقبول',
        'confirmed': 'مؤكد',
        'preparing': 'قيد التحضير',
        'ready': 'جاهز',
        'out_for_delivery': 'في الطريق',
        'handed_over': 'تم التسليم',
        'delivered': 'تم التوصيل',
        'completed': 'مكتمل',
        'rejected': 'مرفوض',
        'cancelled': 'ملغى',
      }[status] ??
      status;

  /// شاشة المعالجة الأصلية في فئة الطلب نفسها.
  String get location => switch (kind) {
        'order' => scopedLocation(RouteNames.orderDetail(id), category),
        'home_cooking' => scopedLocation(RouteNames.homeCookingRequests, category, id: id),
        'chef_booking' => scopedLocation(RouteNames.chefBookingRequests, category, id: id),
        _ => scopedLocation(RouteNames.eventRequests, category, id: id),
      };
}

final multiCategoryInboxProvider = FutureProvider.autoDispose<List<InboxItem>>((ref) async {
  final response = await ref.read(apiClientProvider).get<dynamic>('/vendors/multi-category/inbox');
  final rows = (response.data as Map)['items'] as List? ?? const [];
  return [for (final row in rows) InboxItem.fromJson(row as Map)];
});

/// يقدّم الطلب المفتوح من الوارد إلى أول القائمة.
List<T> focusFirst<T>(List<T> rows, String? id, String Function(T) idOf) {
  if (id == null) return rows;
  return [...rows.where((r) => idOf(r) == id), ...rows.where((r) => idOf(r) != id)];
}
