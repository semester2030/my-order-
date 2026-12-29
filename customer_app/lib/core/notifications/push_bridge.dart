import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:go_router/go_router.dart';

import '../network/api_client.dart';

class PushBridge {
  PushBridge(this.api, this.router);

  static PushBridge? current;

  final ApiClient api;
  final GoRouter router;
  bool ready = false;
  bool sessionReady = false;
  String? permission;
  String? _token;
  String? _pendingDestination;
  int _registerAttempts = 0;

  Future<void> start() async {
    current = this;
    try {
      await Firebase.initializeApp();
    } catch (error) {
      debugPrint('تعذّر تهيئة إشعارات النظام: $error');
      permission = 'unconfigured';
      return;
    }
    final messaging = FirebaseMessaging.instance;
    final settings = await messaging.requestPermission(alert: true, badge: true, sound: true);
    permission = settings.authorizationStatus.name;
    FirebaseMessaging.onMessageOpenedApp.listen(_open);
    final initial = await messaging.getInitialMessage();
    if (initial != null) _open(initial);
    if (settings.authorizationStatus == AuthorizationStatus.denied) return;
    _token = await messaging.getToken();
    messaging.onTokenRefresh.listen((value) {
      _token = value;
      if (sessionReady) _register();
    });
    ready = true;
  }

  Future<void> bindSession() async {
    sessionReady = true;
    _registerAttempts = 0;
    await _register();
    _flushDestination();
  }

  Future<void> unbindSession() async {
    sessionReady = false;
    _pendingDestination = null;
    try {
      await api.post('/notifications/device-token', data: {'token': ''});
    } catch (_) {}
  }

  Future<void> retryIfNeeded() async {
    if (!sessionReady) return;
    if (_registerAttempts == 0) return;
    await _register();
  }

  Future<void> _register() async {
    final token = _token;
    if (token == null || token.isEmpty) return;
    try {
      await api.post('/notifications/device-token', data: {'token': token});
      _registerAttempts = 0;
    } catch (error) {
      _registerAttempts += 1;
      debugPrint('تعذّر تسجيل رمز الجهاز: $error');
      if (_registerAttempts < 4) {
        await Future<void>.delayed(Duration(seconds: _registerAttempts * 2));
        if (sessionReady) await _register();
      }
    }
  }

  void _open(RemoteMessage message) {
    final destination = message.data['destination'];
    if (destination is! String || !destination.startsWith('/')) return;
    if (!sessionReady) {
      _pendingDestination = destination;
      return;
    }
    router.go(destination);
  }

  void _flushDestination() {
    final destination = _pendingDestination;
    if (!sessionReady || destination == null) return;
    _pendingDestination = null;
    router.go(destination);
  }
}
