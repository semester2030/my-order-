import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/network/category_scope.dart';
import 'package:vendor_app/core/routing/route_names.dart';
import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/utils/formatters.dart';
import 'package:vendor_app/core/widgets/error_state.dart';
import 'package:vendor_app/core/widgets/loading_view.dart';
import 'package:vendor_app/modules/menu/presentation/utils/vendor_terms_precheck.dart';

import 'multi_category_data.dart';

const _icons = <String, IconData>{
  'home_cooking': Icons.soup_kitchen_outlined,
  'popular_cooking': Icons.outdoor_grill_outlined,
  'grilling': Icons.local_fire_department_outlined,
  'private_events': Icons.celebration_outlined,
};

AppBar _bar(BuildContext context, String title, bool inShell) => AppBar(
      backgroundColor: AppColors.background,
      foregroundColor: AppColors.textPrimary,
      elevation: 0,
      title: Text(title),
      leading: inShell
          ? IconButton(icon: const Icon(Icons.menu), onPressed: () => Scaffold.of(context).openDrawer())
          : null,
    );

Future<String?> pickCategory(BuildContext context, MultiCategoryAccess access) {
  return showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text('اختر الفئة', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          ),
          for (final c in access.categories)
            ListTile(
              enabled: c.available,
              leading: Icon(_icons[c.category]),
              title: Text(multiCategoryLabel(c.category)),
              subtitle: c.available ? null : const Text('موقوفة من الإدارة'),
              onTap: () => Navigator.of(sheet).pop(c.category),
            ),
        ],
      ),
    ),
  );
}

String addLocationFor(String category) => category == 'private_events'
    ? scopedLocation(RouteNames.eventOffersAdd, category)
    : '${scopedLocation(RouteNames.kitchenWorkspace, category)}&add=1';

class MultiCategoryHubScreen extends ConsumerStatefulWidget {
  const MultiCategoryHubScreen({super.key, required this.access, this.inShell = false});

  final MultiCategoryAccess access;
  final bool inShell;

  @override
  ConsumerState<MultiCategoryHubScreen> createState() => _MultiCategoryHubScreenState();
}

class _MultiCategoryHubScreenState extends ConsumerState<MultiCategoryHubScreen> {
  bool _busy = false;

  Future<void> _add() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final pre = await precheckVendorCombinedTerms(ref);
      if (!mounted) return;
      if (pre.errorMessage != null) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(pre.errorMessage!)));
        return;
      }
      if (!pre.allComplete) {
        final agreed = await context.push<bool>(RouteNames.menuOfferingTerms);
        if (!mounted || agreed != true) return;
      }
      final category = await pickCategory(context, widget.access);
      if (!mounted || category == null) return;
      context.push(addLocationFor(category));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: _bar(context, widget.access.name ?? 'خدماتي', widget.inShell),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          FilledButton.icon(
            onPressed: _busy ? null : _add,
            icon: const Icon(Icons.add),
            label: const Text('إضافة صنف أو خدمة'),
          ),
          const SizedBox(height: 20),
          const Text('إدارة الفئات', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          for (final c in widget.access.categories)
            Card(
              child: ListTile(
                enabled: c.available,
                leading: Icon(_icons[c.category], color: AppColors.primary),
                title: Text(multiCategoryLabel(c.category)),
                subtitle: Text(c.available ? 'الدوائر والعروض المنشورة' : 'موقوفة من الإدارة'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => context.push(scopedLocation(RouteNames.kitchenWorkspace, c.category)),
              ),
            ),
        ],
      ),
    );
  }
}

class MultiCategoryInboxScreen extends ConsumerStatefulWidget {
  const MultiCategoryInboxScreen({super.key});

  @override
  ConsumerState<MultiCategoryInboxScreen> createState() => _MultiCategoryInboxScreenState();
}

class _MultiCategoryInboxScreenState extends ConsumerState<MultiCategoryInboxScreen> {
  String? _filter;

  Future<void> _refresh() async {
    ref.invalidate(multiCategoryInboxProvider);
    try {
      await ref.read(multiCategoryInboxProvider.future);
    } catch (_) {}
  }

  Future<void> _open(InboxItem item) async {
    await context.push(item.location);
    if (mounted) ref.invalidate(multiCategoryInboxProvider);
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<int>(selectedShellTabIndexProvider, (_, next) {
      if (next == 1) ref.invalidate(multiCategoryInboxProvider);
    });
    final inbox = ref.watch(multiCategoryInboxProvider);
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: _bar(context, 'الوارد', true),
      body: inbox.when(
        skipLoadingOnRefresh: true,
        loading: () => const LoadingView(),
        error: (_, __) => ErrorState(message: 'تعذّر جلب الطلبات', onRetry: _refresh),
        data: (all) {
          final items = _filter == null ? all : all.where((i) => i.category == _filter).toList();
          return RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              children: [
                Wrap(
                  spacing: 8,
                  children: [
                    ChoiceChip(label: const Text('الكل'), selected: _filter == null, onSelected: (_) => setState(() => _filter = null)),
                    for (final e in multiCategoryLabels.entries)
                      ChoiceChip(label: Text(e.value), selected: _filter == e.key, onSelected: (_) => setState(() => _filter = e.key)),
                  ],
                ),
                const SizedBox(height: 12),
                if (items.isEmpty)
                  const Padding(padding: EdgeInsets.all(32), child: Center(child: Text('لا توجد طلبات بعد'))),
                for (final item in items)
                  Card(
                    child: ListTile(
                      isThreeLine: true,
                      leading: Icon(_icons[item.category], color: AppColors.primary),
                      title: Text(item.title ?? item.reference ?? item.kindLabel, maxLines: 2, overflow: TextOverflow.ellipsis),
                      subtitle: Text([
                        '${multiCategoryLabel(item.category)} · ${item.kindLabel}',
                        [item.statusLabel, if (item.amount != null) Formatters.currency(item.amount)].join(' · '),
                        [if (item.customerName != null) item.customerName!, if (item.createdAt != null) Formatters.date(item.createdAt)].join(' · '),
                      ].where((line) => line.isNotEmpty).join('\n')),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => _open(item),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// ملخص يجمع طلبات الفئات كلها بدل إحصاءات فئة واحدة.
class MultiCategoryDashboard extends ConsumerWidget {
  const MultiCategoryDashboard({super.key, required this.access});

  final MultiCategoryAccess access;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final inbox = ref.watch(multiCategoryInboxProvider);
    void go(int tab) => ref.read(selectedShellTabIndexProvider.notifier).state = tab;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: _bar(context, access.name ?? 'لوحة التحكم', true),
      body: inbox.when(
        loading: () => const LoadingView(),
        error: (_, __) => ErrorState(message: 'تعذّر جلب الملخص', onRetry: () => ref.invalidate(multiCategoryInboxProvider)),
        data: (items) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(multiCategoryInboxProvider),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                color: AppColors.primaryContainer,
                child: ListTile(
                  leading: const Icon(Icons.inbox_outlined, color: AppColors.primary),
                  title: Text('${items.where((i) => i.status == 'pending').length} بانتظار ردك'),
                  subtitle: Text('إجمالي الطلبات: ${items.length}'),
                  onTap: () => go(1),
                ),
              ),
              for (final c in access.categories)
                ListTile(
                  leading: Icon(_icons[c.category]),
                  title: Text(multiCategoryLabel(c.category)),
                  trailing: Text('${items.where((i) => i.category == c.category).length}'),
                  onTap: () => go(1),
                ),
              const SizedBox(height: 16),
              FilledButton(onPressed: () => go(2), child: const Text('إدارة الأصناف والخدمات')),
            ],
          ),
        ),
      ),
    );
  }
}
