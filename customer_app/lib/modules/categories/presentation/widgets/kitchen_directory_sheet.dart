import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/constants/provider_categories.dart';
import '../../../../core/di/providers.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network/endpoints.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/theme/design_system.dart';

Future<void> openKitchenDirectory(BuildContext context, {String? category}) async {
  final kitchenId = await showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => _KitchenDirectory(initialCategory: category),
  );
  if (kitchenId != null && context.mounted) {
    await context.push('${RouteNames.vendorDetails}/${Uri.encodeComponent(kitchenId)}');
  }
}

class _KitchenDirectory extends StatefulWidget {
  const _KitchenDirectory({this.initialCategory});
  final String? initialCategory;

  @override
  State<_KitchenDirectory> createState() => _KitchenDirectoryState();
}

class _KitchenDirectoryState extends State<_KitchenDirectory> {
  late String _category = ProviderCategories.all.contains(widget.initialCategory)
      ? widget.initialCategory!
      : ProviderCategories.homeCooking;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return FractionallySizedBox(
      heightFactor: 0.78,
      child: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 8),
              child: Text(l.browseKitchens, style: TextStyles.headlineSmall),
            ),
            SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final c in ProviderCategories.all)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(end: 8),
                    child: ChoiceChip(
                      label: Text(l.categoryLabel(c)),
                      selected: _category == c,
                      onSelected: (_) => setState(() => _category = c),
                    ),
                  ),
              ]),
            ),
            Expanded(child: _KitchenResults(key: ValueKey(_category), category: _category)),
          ],
        ),
      ),
    );
  }
}

class _KitchenResults extends ConsumerStatefulWidget {
  const _KitchenResults({super.key, required this.category});
  final String category;

  @override
  ConsumerState<_KitchenResults> createState() => _KitchenResultsState();
}

class _KitchenResultsState extends ConsumerState<_KitchenResults> {
  final _rows = <Map<String, dynamic>>[];
  String? _next;
  bool _loading = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final response = await ref.read(apiClientProvider).get<Map<String, dynamic>>(
        '/kitchen-experience/directory/${widget.category}',
        queryParameters: {if (_next != null) 'after': _next},
      );
      final data = response.data;
      if (data == null || data['items'] is! List) throw const FormatException();
      final items = (data['items'] as List).cast<Map<String, dynamic>>();
      final next = data['next'] as String?;
      if (!mounted) return;
      setState(() {
        final ids = _rows.map((row) => row['id']).toSet();
        _rows.addAll(items.where((row) => row['id'] is String && ids.add(row['id'])));
        _next = next;
      });
    } catch (_) {
      final fallback = await _fallbackDirectory();
      if (!mounted) return;
      if (fallback != null) {
        setState(() {
          final ids = _rows.map((row) => row['id']).toSet();
          _rows.addAll(fallback.where((row) => row['id'] is String && ids.add(row['id'])));
          _next = null;
          _failed = fallback.isEmpty;
        });
      } else {
        setState(() => _failed = true);
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<List<Map<String, dynamic>>?> _fallbackDirectory() async {
    try {
      final response = await ref.read(apiClientProvider).get(
        Endpoints.feedBrowse,
        queryParameters: {'category': widget.category, 'limit': 24, 'page': 1},
      );
      final data = response.data;
      final items = data is Map ? data['items'] : null;
      if (items is! List) return null;
      final rows = <Map<String, dynamic>>[];
      final seen = <String>{};
      for (final item in items) {
        if (item is! Map) continue;
        final vendor = item['vendor'];
        if (vendor is! Map || vendor['id'] is! String) continue;
        final id = vendor['id'] as String;
        if (!seen.add(id)) continue;
        rows.add({
          'id': id,
          'name': vendor['name'] ?? vendor['tradeName'] ?? '',
          'city': vendor['city'] ?? '',
          'logo': vendor['logo'],
          'acceptingOrders': vendor['isAcceptingOrders'] ?? vendor['acceptingOrders'] ?? true,
        });
      }
      return rows;
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    if (_rows.isEmpty && !_loading && !_failed) {
      return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(l.kitchenDirectoryEmpty)));
    }
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      separatorBuilder: (_, __) => const Divider(height: 1),
      itemCount: _rows.length + ((_next != null || _loading || _failed) ? 1 : 0),
      itemBuilder: (context, index) {
        if (index == _rows.length) {
          if (_loading) return const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator()));
          return Column(children: [
            if (_failed) Text(l.kitchenDirectoryError),
            TextButton(onPressed: _load, child: Text(_failed ? l.retry : l.moreKitchens)),
          ]);
        }
        final row = _rows[index];
        final logo = Endpoints.resolveMenuImageUrl(row['logo'] as String?);
        final city = row['city'] as String? ?? '';
        final details = [
          if (city.isNotEmpty) city,
          if (row['acceptingOrders'] != true) l.kitchenCurrentlyClosed,
        ];
        return ListTile(
          contentPadding: const EdgeInsets.symmetric(vertical: 4, horizontal: 6),
          leading: CircleAvatar(
            backgroundColor: AppColors.primaryContainer,
            foregroundImage: logo == null ? null : NetworkImage(logo),
            onForegroundImageError: logo == null ? null : (_, __) {},
            child: const Icon(Icons.storefront_outlined, color: AppColors.primary),
          ),
          title: Text(row['name'] as String, style: TextStyles.titleSmall),
          subtitle: details.isEmpty ? null : Text(details.join(' · ')),
          trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 16),
          onTap: () => Navigator.pop(context, row['id'] as String),
        );
      },
    );
  }
}
