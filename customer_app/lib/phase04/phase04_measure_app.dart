import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../modules/kitchen_experience/presentation/screens/kitchen_gate_screen.dart';
import 'phase04_probe.dart';

const _vendorId = String.fromEnvironment(
  'PHASE04_VENDOR_ID',
  defaultValue: '11111111-1111-4111-8111-111111111111',
);
const _collector = String.fromEnvironment('PHASE04_COLLECTOR');
const _network = String.fromEnvironment('PHASE04_NETWORK', defaultValue: 'reference');
const _attempts = int.fromEnvironment('PHASE04_ATTEMPTS', defaultValue: 50);
const _timeoutMs = int.fromEnvironment('PHASE04_TIMEOUT_MS', defaultValue: 15000);
const _kabsaId = 'e06efa0e-99c7-4b06-8cde-81e7ddce73f5';
const _fattoushName = 'فتوش';

class Phase04MeasureApp extends StatelessWidget {
  const Phase04MeasureApp({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(
      debugShowCheckedModeBanner: false,
      locale: Locale('ar'),
      home: Directionality(
        textDirection: TextDirection.rtl,
        child: Phase04MeasureHome(),
      ),
    );
  }
}

class Phase04MeasureHome extends StatefulWidget {
  const Phase04MeasureHome({super.key});

  @override
  State<Phase04MeasureHome> createState() => _Phase04MeasureHomeState();
}

class _Phase04MeasureHomeState extends State<Phase04MeasureHome> {
  final _events = <Map<String, Object?>>[];
  String _status = 'بدء القياس';
  Map<String, Object?>? _report;
  Key _sceneKey = UniqueKey();
  bool _showScene = false;
  double _textScale = 1;

  @override
  void initState() {
    super.initState();
    Phase04Probe.sink = (kind, data) {
      _events.add({'kind': kind, ...data});
    };
    WakelockPlus.enable();
    Timer.periodic(const Duration(seconds: 5), (_) {
      _post({
        'partial': true,
        'heartbeat': true,
        'platform': const String.fromEnvironment('PHASE04_PLATFORM', defaultValue: 'ios'),
        'network': _network,
        'status': _status,
        'events': _events.length,
      });
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _post({
        'partial': true,
        'heartbeat': true,
        'platform': const String.fromEnvironment('PHASE04_PLATFORM', defaultValue: 'ios'),
        'network': _network,
        'status': 'بدأت الحلقة',
      });
      _run();
    });
  }

  Future<void> _post(Map<String, Object?> body) async {
    if (_collector.isEmpty) return;
    final client = HttpClient();
    try {
      final req = await client.postUrl(Uri.parse('$_collector/result'));
      req.headers.contentType = ContentType.json;
      req.add(utf8.encode(jsonEncode(body)));
      await req.close();
    } catch (_) {
    } finally {
      client.close(force: true);
    }
  }

  Future<void> _openScene({bool cold = false}) async {
    if (cold) {
      PaintingBinding.instance.imageCache.clear();
      PaintingBinding.instance.imageCache.clearLiveImages();
    }
    setState(() {
      _showScene = false;
      _sceneKey = UniqueKey();
    });
    await Future<void>.delayed(const Duration(milliseconds: 80));
    _events.clear();
    setState(() => _showScene = true);
  }

  Future<bool> _waitForScene() async {
    final deadline = DateTime.now().add(const Duration(milliseconds: _timeoutMs));
    while (DateTime.now().isBefore(deadline)) {
      final offers = Phase04Probe.offers?.call() ?? const [];
      if (offers.isNotEmpty) return true;
      await Future<void>.delayed(const Duration(milliseconds: 40));
    }
    return false;
  }

  Future<Map<String, Object?>> _waitFor(
    bool Function(Map<String, Object?> event) test, {
    required int startedUs,
  }) async {
    final deadline = DateTime.now().add(const Duration(milliseconds: _timeoutMs));
    while (DateTime.now().isBefore(deadline)) {
      for (final event in List<Map<String, Object?>>.from(_events)) {
        if (test(event)) {
          final shown = event['shownUs'] as int? ?? Phase04Probe.clock.elapsedMicroseconds;
          return {
            'ok': true,
            'ms': (shown - startedUs) / 1000.0,
            'event': event,
          };
        }
      }
      await Future<void>.delayed(const Duration(milliseconds: 16));
    }
    return {'ok': false, 'ms': null, 'reason': 'timeout'};
  }

  Future<Map<String, Object?>> _firstFrameAttempt(int index) async {
    final started = Phase04Probe.clock.elapsedMicroseconds;
    await _openScene(cold: true);
    await _waitForScene();
    final video = await _waitFor(
      (event) => event['kind'] == 'video-frame',
      startedUs: started,
    );
    Map<String, Object?>? cover;
    if (video['ok'] != true) {
      cover = await _waitFor(
        (event) => event['kind'] == 'cover-frame',
        startedUs: started,
      );
    } else {
      for (final event in _events) {
        if (event['kind'] == 'cover-frame') {
          cover = {
            'ok': true,
            'ms': ((event['shownUs'] as int) - started) / 1000.0,
          };
          break;
        }
      }
    }
    return {
      'attempt': index,
      'path': 'first-frame',
      'cold': true,
      'ok': video['ok'] == true,
      'ms': video['ms'],
      'coverMs': cover?['ms'],
      'reason': video['ok'] == true ? null : (video['reason'] ?? 'no-video-frame'),
    };
  }

  Future<Map<String, Object?>> _switchAttempt(int index) async {
    if (!_showScene) await _openScene();
    await _waitForScene();
    final offers = Phase04Probe.offers?.call() ?? const [];
    Map<String, dynamic>? kabsa;
    Map<String, dynamic>? neighbor;
    for (final offer in offers) {
      if (offer['id'] == _kabsaId) kabsa = offer;
    }
    if (kabsa != null) {
      final i = offers.indexWhere((offer) => offer['id'] == _kabsaId);
      if (i >= 0 && i + 1 < offers.length) neighbor = offers[i + 1];
      if (neighbor == null && i > 0) neighbor = offers[i - 1];
    }
    neighbor ??= offers.cast<Map<String, dynamic>?>().firstWhere(
          (offer) => offer?['name'] == _fattoushName,
          orElse: () => offers.isEmpty ? null : offers.first,
        );
    if (neighbor == null) {
      return {'attempt': index, 'path': 'switch', 'ok': false, 'reason': 'no-neighbor'};
    }
    await Phase04Probe.selectOffer?.call(neighbor['id'] as String);
    await Future<void>.delayed(const Duration(milliseconds: 250));
    _events.removeWhere((event) => event['kind'] == 'cover-frame' || event['kind'] == 'scene-built');
    final started = Phase04Probe.clock.elapsedMicroseconds;
    await Phase04Probe.selectOffer?.call(_kabsaId);
    final ready = await _waitFor((event) {
      if (event['kind'] != 'scene-built') return false;
      final name = '${event['name']}';
      final action = event['action'];
      final hasCover = _events.any((item) => item['kind'] == 'cover-frame' || item['kind'] == 'video-frame');
      return name.contains('كبسة') && action == 'add_to_cart' && hasCover;
    }, startedUs: started,);
    return {
      'attempt': index,
      'path': 'switch',
      'cold': false,
      'ok': ready['ok'] == true,
      'ms': ready['ms'],
      'reason': ready['ok'] == true ? null : ready['reason'],
      'neighbor': neighbor['name'],
    };
  }

  Future<Map<String, Object?>> _journey() async {
    final steps = <Map<String, Object?>>[];
    await _openScene(cold: true);
    await _waitForScene();
    await Future<void>.delayed(const Duration(seconds: 2));
    steps.add({'step': 'promo', 'events': _events.map((e) => e['kind']).toList()});
    await Phase04Probe.selectOffer?.call(_kabsaId);
    await Future<void>.delayed(const Duration(milliseconds: 800));
    final offers = Phase04Probe.offers?.call() ?? const [];
    final fattoush = offers.where((offer) => offer['name'] == _fattoushName).toList();
    if (fattoush.isNotEmpty) {
      await Phase04Probe.selectOffer?.call(fattoush.first['id'] as String);
      await Future<void>.delayed(const Duration(milliseconds: 800));
    }
    steps.add({
      'step': 'kabsa-fattoush',
      'selected': Phase04Probe.offers?.call().where((o) => o['id'] == (fattoush.isEmpty ? _kabsaId : fattoush.first['id'])).map((o) => o['name']).toList(),
    });
    return {'steps': steps, 'offerCount': offers.length};
  }

  Future<void> _run() async {
    try {
      await _runBody();
    } catch (error) {
      await _post({
        'partial': true,
        'platform': const String.fromEnvironment('PHASE04_PLATFORM', defaultValue: 'ios'),
        'network': _network,
        'error': '$error',
        'status': _status,
      });
      if (mounted) setState(() => _status = 'توقف القياس');
    }
  }

  Future<void> _runBody() async {
    final first = <Map<String, Object?>>[];
    final switches = <Map<String, Object?>>[];
    setState(() => _status = 'قياس أول إطار');
    for (var i = 1; i <= _attempts; i++) {
      setState(() => _status = 'أول إطار $i/$_attempts');
      first.add(await _firstFrameAttempt(i));
      await _post({'partial': true, 'platform': const String.fromEnvironment('PHASE04_PLATFORM', defaultValue: 'ios'), 'network': _network, 'firstFrame': first});
    }
    setState(() => _status = 'قياس التبديل');
    await _openScene();
    await _waitForScene();
    for (var i = 1; i <= _attempts; i++) {
      setState(() => _status = 'تبديل $i/$_attempts');
      switches.add(await _switchAttempt(i));
    }
    setState(() {
      _textScale = 1.6;
      _status = 'تكبير النص';
    });
    await _openScene();
    await _waitForScene();
    await Phase04Probe.selectOffer?.call(_kabsaId);
    await Future<void>.delayed(const Duration(seconds: 1));
    final enlarged = _events.where((e) => e['kind'] == 'scene-built').toList();
    final journey = await _journey();
    var walked = 0;
    final memory = <Map<String, Object?>>[];
    final offers = Phase04Probe.offers?.call() ?? const [];
    for (final offer in offers.take(30)) {
      await Phase04Probe.selectOffer?.call(offer['id'] as String);
      walked++;
      memory.add({
        'walk': walked,
        'players': Phase04Probe.activePlayers?.call() ?? -1,
        'rss': ProcessInfo.currentRss,
      });
    }
    for (final offer in offers.take(30)) {
      await Phase04Probe.selectOffer?.call(offer['id'] as String);
    }
    final report = {
      'platform': const String.fromEnvironment('PHASE04_PLATFORM', defaultValue: 'ios'),
      'network': _network,
      'attempts': _attempts,
      'textScale': _textScale,
      'firstFrame': first,
      'switch': switches,
      'enlargedText': enlarged.isEmpty ? null : enlarged.last,
      'journey': journey,
      'memory': memory,
      'playersAfterWalk': Phase04Probe.activePlayers?.call(),
      'rssAfterWalk': ProcessInfo.currentRss,
    };
    await _post(report);
    setState(() {
      _report = report;
      _status = 'اكتمل القياس';
      _showScene = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MediaQuery(
      data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(_textScale)),
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(
          children: [
            if (_showScene)
              KitchenGateScreen(key: _sceneKey, vendorId: _vendorId),
            Align(
              alignment: Alignment.topCenter,
              child: SafeArea(
                child: Text(_status, style: const TextStyle(color: Colors.white70)),
              ),
            ),
            if (_report != null)
              const Center(child: Text('حُفظ القياس', style: TextStyle(color: Colors.white))),
          ],
        ),
      ),
    );
  }
}
