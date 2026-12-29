import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app.dart';
import 'core/storage/local_storage.dart';
import 'phase04/phase04_measure_app.dart';
import 'phase04/phase04_probe.dart';

/// Bootstrap function to initialize app
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Set preferred orientations
  await SystemChrome.setPreferredOrientations([
    DeviceOrientation.portraitUp,
    DeviceOrientation.portraitDown,
  ]);

  // Initialize local storage
  final localStorage = LocalStorage();
  await localStorage.init();

  // Run app
  if (Phase04Probe.enabled) {
    runApp(const ProviderScope(child: Phase04MeasureApp()));
    return;
  }
  runApp(
    const ProviderScope(
      child: MyApp(),
    ),
  );
}
