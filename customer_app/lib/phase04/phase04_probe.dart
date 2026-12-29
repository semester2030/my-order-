import 'package:flutter/scheduler.dart';

/// قناة قياس المرحلة الرابعة. لا تعمل إلا مع PHASE04_MEASURE=true.
class Phase04Probe {
  Phase04Probe._();

  static const enabled = bool.fromEnvironment('PHASE04_MEASURE');
  static void Function(String kind, Map<String, Object?> data)? sink;
  static final Stopwatch clock = Stopwatch()..start();

  static Future<void> Function(String offerId)? selectOffer;
  static Future<void> Function()? showPromo;
  static List<Map<String, dynamic>> Function()? offers;
  static int Function()? activePlayers;

  static void mark(String kind, [Map<String, Object?> data = const {}]) {
    if (!enabled) return;
    final at = clock.elapsedMicroseconds;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      sink?.call(kind, {...data, 'monoUs': at, 'shownUs': clock.elapsedMicroseconds});
    });
  }
}
