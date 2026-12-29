import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/dark_theme.dart';
import 'core/routing/app_router.dart';
import 'core/routing/route_names.dart';
import 'core/di/providers.dart';
import 'core/localization/app_localizations.dart';
import 'modules/auth/presentation/providers/auth_notifier.dart';
import 'modules/auth/presentation/providers/guest_mode_notifier.dart';
import 'core/notifications/push_bridge.dart';

class MyApp extends ConsumerStatefulWidget {
  const MyApp({super.key});

  @override
  ConsumerState<MyApp> createState() => _MyAppState();
}

class _MyAppState extends ConsumerState<MyApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final push = PushBridge(ref.read(apiClientProvider), ref.read(routerProvider));
      push.start().then((_) {
        final auth = ref.read(authNotifierProvider);
        auth.maybeWhen(
          authenticated: (_) => push.bindSession(),
          orElse: () {},
        );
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
    super.didChangeAppLifecycleState(state);
    if (state == AppLifecycleState.resumed) {
      Future.microtask(() async {
        final authState = ref.read(authNotifierProvider);
        final isAuth = authState.when(
          initial: () => false,
          loading: () => false,
          authenticated: (_) => true,
          unauthenticated: () => false,
          error: (_) => false,
        );
        if (isAuth) {
          await PushBridge.current?.retryIfNeeded();
        } else {
          final isGuest = ref.read(guestModeProvider);
          if (!isGuest) {
            final router = ref.read(routerProvider);
            router.go(RouteNames.splash);
          }
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);
    final locale = ref.watch(localeProvider);
    ref.listen(authNotifierProvider, (previous, next) {
      next.maybeWhen(
        authenticated: (_) => PushBridge.current?.bindSession(),
        unauthenticated: () => PushBridge.current?.unbindSession(),
        orElse: () {},
      );
    });

    return MaterialApp.router(
      title: locale.languageCode == 'ar' ? 'مطبخ البيت' : 'Home Kitchen',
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
