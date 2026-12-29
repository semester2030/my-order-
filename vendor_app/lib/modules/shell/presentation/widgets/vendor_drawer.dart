import 'package:vendor_app/core/network/category_scope.dart';
import 'package:vendor_app/modules/multi_category/multi_category_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/widgets/branded_logo.dart';
import 'package:vendor_app/core/routing/route_names.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/config/feature_flags.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/modules/profile/presentation/providers/profile_state.dart';

/// القائمة الجانبية — ثيم موحد (الطلبات الجانبية لـ popular_cooking، إلخ).
class VendorDrawer extends ConsumerWidget {
  const VendorDrawer({
    super.key,
    this.currentRoute,
    this.onTapItem,
  });

  final String? currentRoute;
  final void Function(String route)? onTapItem;

  static MultiCategoryAccess? _multi(WidgetRef ref) => ref.watch(multiCategoryAccessProvider);

  static bool _showSideOrders(WidgetRef ref) {
    final multi = _multi(ref);
    if (multi != null) return FeatureFlags.sideOrdersEnabled && multi.canUse('popular_cooking');
    if (!FeatureFlags.sideOrdersEnabled) return false;
    final state = ref.watch(profileNotifierProvider);
    if (state is ProfileLoaded) {
      return state.profile.providerCategory == 'popular_cooking';
    }
    return false;
  }

  static bool _showPrivateEvents(WidgetRef ref) {
    final multi = _multi(ref);
    if (multi != null) return multi.canUse('private_events');
    final state = ref.watch(profileNotifierProvider);
    if (state is ProfileLoaded) {
      final category = state.profile.providerCategory;
      return category == 'private_events' || category == 'home_cooking';
    }
    return false;
  }

  static bool _showChefBookingRequests(WidgetRef ref) {
    if (_multi(ref) != null) return false;
    final state = ref.watch(profileNotifierProvider);
    if (state is ProfileLoaded) {
      final c = state.profile.providerCategory;
      return c == 'popular_cooking' || c == 'grilling';
    }
    return false;
  }

  static bool _showHomeCookingRequests(WidgetRef ref) {
    final state = ref.watch(profileNotifierProvider);
    if (state is ProfileLoaded) {
      return state.profile.providerCategory == 'home_cooking';
    }
    return false;
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final multi = VendorDrawer._multi(ref) != null;
    return Drawer(
      backgroundColor: AppColors.surfaceElevated,
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: EdgeInsets.all(Insets.lg),
              child: Row(
                children: [
                  BrandedLogo(
                    assetPath: 'assets/images/logo.jpeg',
                    size: 72,
                    cornerRadius: 36,
                    displayZoom: 1.28,
                  ),
                  SizedBox(width: Insets.md),
                  Expanded(
                    child: Text(
                      l10n.appTitle,
                      style: TextStyles.headlineSmall.copyWith(
                        color: AppColors.primary,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Divider(height: 1, color: AppColors.divider),
            ListTile(
              leading: Icon(Icons.dashboard, color: AppColors.primary, size: IconSizes.md),
              title: Text(
                l10n.dashboard,
                style: TextStyles.bodyLarge.copyWith(color: AppColors.textPrimary),
              ),
              selected: currentRoute == RouteNames.shell &&
                  ref.watch(selectedShellTabIndexProvider) == 0,
              onTap: () {
                ref.read(selectedShellTabIndexProvider.notifier).state = 0;
                Navigator.of(context).pop();
                if (onTapItem != null) {
                  onTapItem!(RouteNames.shell);
                } else {
                  context.go(RouteNames.shell);
                }
              },
            ),
            ListTile(
              leading: Icon(
                VendorDrawer._showHomeCookingRequests(ref)
                    ? Icons.home_work_outlined
                    : Icons.receipt_long,
                color: AppColors.textSecondary,
                size: IconSizes.md,
              ),
              title: Text(
                multi
                    ? 'الوارد'
                    : VendorDrawer._showHomeCookingRequests(ref)
                    ? l10n.homeCookingRequests
                    : l10n.orders,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              selected: currentRoute == RouteNames.shell &&
                  ref.watch(selectedShellTabIndexProvider) == 1,
              onTap: () {
                ref.read(selectedShellTabIndexProvider.notifier).state = 1;
                Navigator.of(context).pop();
                if (onTapItem != null) {
                  onTapItem!(RouteNames.shell);
                } else {
                  context.go(RouteNames.shell);
                }
              },
            ),
            ListTile(
              leading: Icon(Icons.ondemand_video_outlined, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                l10n.menu,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              selected: currentRoute == RouteNames.shell &&
                  ref.watch(selectedShellTabIndexProvider) == 2,
              onTap: () {
                ref.read(selectedShellTabIndexProvider.notifier).state = 2;
                Navigator.of(context).pop();
                if (onTapItem != null) {
                  onTapItem!(RouteNames.shell);
                } else {
                  context.go(RouteNames.shell);
                }
              },
            ),
            ListTile(
              leading: Icon(Icons.restaurant_menu, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                l10n.services,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              selected: currentRoute == RouteNames.shell &&
                  ref.watch(selectedShellTabIndexProvider) == 3,
              onTap: () {
                ref.read(selectedShellTabIndexProvider.notifier).state = 3;
                Navigator.of(context).pop();
                if (onTapItem != null) {
                  onTapItem!(RouteNames.shell);
                } else {
                  context.go(RouteNames.shell);
                }
              },
            ),
            if (VendorDrawer._showSideOrders(ref)) ...[
              ListTile(
                leading: Icon(Icons.add_circle_outline, color: AppColors.textSecondary, size: IconSizes.md),
                title: Text(
                  l10n.sideOrders,
                  style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
                ),
                onTap: () {
                  Navigator.of(context).pop();
                  context.push(scopedLocation(RouteNames.sideOrders, multi ? 'popular_cooking' : null));
                },
              ),
            ],
            if (VendorDrawer._showChefBookingRequests(ref)) ...[
              ListTile(
                leading: Icon(Icons.event_note, color: AppColors.textSecondary, size: IconSizes.md),
                title: Text(
                  l10n.chefBookingRequests,
                  style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
                ),
                onTap: () {
                  Navigator.of(context).pop();
                  context.push(RouteNames.chefBookingRequests);
                },
              ),
            ],
            if (VendorDrawer._showPrivateEvents(ref)) ...[
              ListTile(
                leading: Icon(Icons.celebration, color: AppColors.textSecondary, size: IconSizes.md),
                title: Text(
                  l10n.eventOffers,
                  style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
                ),
                onTap: () {
                  Navigator.of(context).pop();
                  context.push(scopedLocation(RouteNames.eventOffers, multi ? 'private_events' : null));
                },
              ),
              if (!multi) ListTile(
                leading: Icon(Icons.mail_outline, color: AppColors.textSecondary, size: IconSizes.md),
                title: Text(
                  l10n.eventRequests,
                  style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
                ),
                onTap: () {
                  Navigator.of(context).pop();
                  context.push(RouteNames.eventRequests);
                },
              ),
            ],
            ListTile(
              leading: Icon(Icons.auto_awesome_mosaic_outlined, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                'مشهد المطبخ',
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              onTap: () {
                Navigator.of(context).pop();
                if (multi) {
                  ref.read(selectedShellTabIndexProvider.notifier).state = 2;
                  context.go(RouteNames.shell);
                } else {
                  context.push(RouteNames.kitchenWorkspace);
                }
              },
            ),
            ListTile(
              leading: Icon(Icons.analytics_outlined, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                l10n.analytics,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              onTap: () {
                Navigator.of(context).pop();
                context.push(RouteNames.analytics);
              },
            ),
            ListTile(
              leading: Icon(Icons.video_library, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                l10n.videos,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              onTap: () {
                Navigator.of(context).pop();
                context.push(RouteNames.videos);
              },
            ),
            ListTile(
              leading: Icon(Icons.settings, color: AppColors.textSecondary, size: IconSizes.md),
              title: Text(
                l10n.settings,
                style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
              ),
              selected: currentRoute == RouteNames.shell &&
                  ref.watch(selectedShellTabIndexProvider) == 4,
              onTap: () {
                ref.read(selectedShellTabIndexProvider.notifier).state = 4;
                Navigator.of(context).pop();
                if (onTapItem != null) {
                  onTapItem!(RouteNames.shell);
                } else {
                  context.go(RouteNames.shell);
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}
