import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/di/providers.dart';
import '../../../../core/widgets/error_state.dart';
import '../../../../core/widgets/loading_view.dart';
import '../../../vendors/presentation/screens/vendor_screen.dart';
import 'kitchen_scene_screen.dart';

/// يفتح مشهد التجربة فقط إذا أعاد الخادم أن المطبخ مفعّل.
class KitchenGateScreen extends ConsumerStatefulWidget {
  const KitchenGateScreen({super.key, required this.vendorId});

  final String vendorId;

  @override
  ConsumerState<KitchenGateScreen> createState() => _KitchenGateScreenState();
}

class _KitchenGateScreenState extends ConsumerState<KitchenGateScreen> {
  bool _loading = true;
  String? _error;
  bool _enabled = false;
  String? _resolvedVendorId;

  static final _uuid = RegExp(
    r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$',
  );

  @override
  void initState() {
    super.initState();
    _resolve();
  }

  Future<void> _resolve() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      var vendorId = widget.vendorId;
      if (!_uuid.hasMatch(vendorId)) {
        final bySlug = await ref
            .read(apiClientProvider)
            .get('/kitchen-experience/kitchens/$vendorId');
        final scene = bySlug.data;
        if (scene is Map && scene['vendorId'] is String) {
          vendorId = scene['vendorId'] as String;
        } else {
          throw StateError('تعذّر ربط رمز المطبخ');
        }
        if (!mounted) return;
        setState(() {
          _resolvedVendorId = vendorId;
          _enabled = scene['enabled'] == true;
          _loading = false;
        });
        return;
      }
      final response = await ref
          .read(apiClientProvider)
          .get('/kitchen-experience/resolve/$vendorId');
      final data = response.data;
      final enabled = data is Map && data['enabled'] == true;
      if (!mounted) return;
      setState(() {
        _resolvedVendorId = vendorId;
        _enabled = enabled;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: LoadingView());
    if (_error != null) {
      return Scaffold(
        body: ErrorState(message: _error!, onRetry: _resolve),
      );
    }
    final vendorId = _resolvedVendorId ?? widget.vendorId;
    if (_enabled) return KitchenSceneScreen(vendorId: vendorId);
    return VendorScreen(vendorId: vendorId);
  }
}
