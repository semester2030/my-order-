import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/localization/app_localizations.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/dark_theme.dart';
import 'core/di/providers.dart';
import 'core/notifications/push_bridge.dart';
import 'modules/auth/presentation/providers/session_state.dart';

/// Root widget for Vendor App (Phase 16: + locale و localizations).
class VendorApp extends ConsumerStatefulWidget {
  const VendorApp({super.key});

  @override
  ConsumerState<VendorApp> createState() => _VendorAppState();
}

class _VendorAppState extends ConsumerState<VendorApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final push = PushBridge(ref.read(apiClientProvider), ref.read(routerProvider));
      push.start().then((_) {
        if (ref.read(sessionNotifierProvider) is SessionAuthenticated) {
          push.bindSession();
        }
      });
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      PushBridge.current?.retryIfNeeded();
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);
    final locale = ref.watch(localeProvider);
    ref.listen(sessionNotifierProvider, (previous, next) {
      if (next is SessionAuthenticated) {
        PushBridge.current?.bindSession();
      } else if (next is SessionUnauthenticated) {
        PushBridge.current?.unbindSession();
      }
    });

    return MaterialApp.router(
      title: 'شيف مطبخ البيت',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: DarkTheme.darkTheme,
      themeMode: ThemeMode.light,
      locale: locale,
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        AppLocalizations.delegate,
      ],
      supportedLocales: AppLocalizations.supportedLocales,
      routerConfig: router,
    );
  }
}
