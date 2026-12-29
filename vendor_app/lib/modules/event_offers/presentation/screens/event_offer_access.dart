import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/widgets/error_state.dart';
import 'package:vendor_app/core/widgets/loading_view.dart';
import 'package:vendor_app/modules/profile/presentation/providers/profile_state.dart';

/// Checks the same profile for drawer, workspace links and direct navigation.
class EventOfferAccess extends ConsumerStatefulWidget {
  const EventOfferAccess({super.key, required this.child});
  final Widget child;

  @override
  ConsumerState<EventOfferAccess> createState() => _EventOfferAccessState();
}

class _EventOfferAccessState extends ConsumerState<EventOfferAccess> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && ref.read(profileNotifierProvider) is ProfileInitial) {
        ref.read(profileNotifierProvider.notifier).loadProfile();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(profileNotifierProvider);
    if (state is ProfileLoaded && state.profile.canManageEventOffers) return widget.child;
    return Scaffold(
      appBar: AppBar(title: const Text('باقات المناسبات')),
      body: switch (state) {
        ProfileLoaded() => const Center(child: Text('إدارة باقات المناسبات غير مفعّلة لهذا الحساب.')),
        ProfileError(:final message) || ProfileSaveError(:final message) => ErrorState(
            message: message, onRetry: () => ref.read(profileNotifierProvider.notifier).loadProfile()),
        _ => const LoadingView(),
      },
    );
  }
}
