import 'package:vendor_app/modules/multi_category/multi_category_data.dart';
import 'package:vendor_app/modules/multi_category/multi_category_screens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/modules/dashboard/presentation/screens/dashboard_screen.dart';
import 'package:vendor_app/modules/kitchen_experience/presentation/screens/kitchen_workspace_screen.dart';
import 'package:vendor_app/modules/menu/presentation/screens/menu_screen.dart';
import 'package:vendor_app/modules/home_cooking_requests/presentation/screens/home_cooking_requests_screen.dart';
import 'package:vendor_app/modules/orders/presentation/screens/orders_screen.dart';
import 'package:vendor_app/modules/profile/presentation/providers/profile_state.dart';
import 'package:vendor_app/modules/profile/presentation/screens/settings_screen.dart';
import 'package:vendor_app/modules/services/presentation/screens/services_screen.dart';
import 'package:vendor_app/modules/shell/presentation/widgets/vendor_bottom_nav.dart';
import 'package:vendor_app/modules/shell/presentation/widgets/vendor_drawer.dart';

/// Shell — ثيم موحد: Drawer + body (Dashboard / Orders / Menu / Services / Settings) + Bottom Nav.
class ShellScreen extends ConsumerStatefulWidget {
  const ShellScreen({super.key});

  @override
  ConsumerState<ShellScreen> createState() => _ShellScreenState();
}

class _ShellScreenState extends ConsumerState<ShellScreen> {
  bool? _experienceEnabled;
  String? _resolvedVendorId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      resetMultiCategorySession(ref);
      final st = ref.read(profileNotifierProvider);
      if (st is! ProfileLoaded) {
        ref.read(profileNotifierProvider.notifier).loadProfile();
      } else {
        _resolveExperience(st.profile.id);
      }
    });
  }

  Future<void> _resolveExperience(String vendorId) async {
    if (_resolvedVendorId == vendorId && _experienceEnabled != null) return;
    try {
      final response = await ref.read(apiClientProvider).get('/kitchen-experience/resolve/$vendorId');
      final enabled = response.data is Map && response.data['enabled'] == true;
      if (!mounted) return;
      setState(() {
        _resolvedVendorId = vendorId;
        _experienceEnabled = enabled;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _resolvedVendorId = vendorId;
        _experienceEnabled = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final selectedIndex = ref.watch(selectedShellTabIndexProvider);
    final profileState = ref.watch(profileNotifierProvider);
    final isHomeCookingVendor =
        profileState is ProfileLoaded && profileState.profile.providerCategory == 'home_cooking';
    if (profileState is ProfileLoaded) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _resolveExperience(profileState.profile.id));
    }
    final l10n = AppLocalizations.of(context);
    final access = ref.watch(multiCategoryAccessProvider);
    final menuTab = _experienceEnabled == true
        ? const KitchenWorkspaceScreen(inMenuTab: true)
        : const MenuScreen(showDrawerButton: true);

    return Scaffold(
      backgroundColor: AppColors.background,
      drawer: const VendorDrawer(currentRoute: '/shell'),
      body: IndexedStack(
        index: selectedIndex,
        children: [
          if (access != null) ...[
            MultiCategoryDashboard(access: access),
            const MultiCategoryInboxScreen(),
            MultiCategoryHubScreen(access: access, inShell: true),
            MultiCategoryHubScreen(access: access, inShell: true),
          ] else ...[
            const DashboardScreen(showDrawerButton: true),
            isHomeCookingVendor
                ? const HomeCookingRequestsScreen(showDrawerButton: true)
                : const OrdersScreen(showDrawerButton: true),
            menuTab,
            const ServicesScreen(showDrawerButton: true),
          ],
          const SettingsScreen(showDrawerButton: true),
        ],
      ),
      bottomNavigationBar: VendorBottomNav(
        currentIndex: selectedIndex,
        ordersTabLabel: access != null ? 'الوارد' : (isHomeCookingVendor ? l10n.homeCookingRequests : null),
        onTap: (index) => ref.read(selectedShellTabIndexProvider.notifier).state = index,
      ),
    );
  }
}
