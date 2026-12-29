import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';

import '../../../../core/auth/require_customer_auth.dart';
import '../../../../core/constants/provider_categories.dart';
import '../../../../core/di/providers.dart';
import '../../../../core/network/endpoints.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/theme/design_system.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/error_state.dart';
import '../../../../core/widgets/loading_view.dart';
import '../../../../phase04/phase04_probe.dart';

class KitchenSceneScreen extends ConsumerStatefulWidget {
  const KitchenSceneScreen({super.key, required this.vendorId});

  final String vendorId;

  @override
  ConsumerState<KitchenSceneScreen> createState() => _KitchenSceneScreenState();
}

class _KitchenSceneScreenState extends ConsumerState<KitchenSceneScreen>
    with WidgetsBindingObserver {
  Map<String, dynamic>? _scene;
  String? _error;
  bool _loading = true;
  String? _circleKey;
  final Map<String, String> _lastOfferByCircle = {};
  String? _selectedOfferId;
  bool _showingPromo = true;
  int _quantity = 1;
  bool _adding = false;
  Map<String, dynamic>? _suggestion;
  String? _suggestionError;
  String? _pendingIdempotencyKey;
  String? _pendingOfferId;
  VideoPlayerController? _player;
  String? _playerUrl;
  int _playerGeneration = 0;
  bool _playerFailed = false;
  bool _muted = false;
  Duration _clipPosition = Duration.zero;
  int _imageIndex = 0;
  bool _imageZoomed = false;
  bool _photosActive = false;
  bool _pausedByUser = false;
  final Map<String, double> _stripOffsets = {};

  bool _covered = false;
  bool _foreground = true;
  DateTime? _visibleSince;
  Timer? _viewTimer;
  bool _viewSent = false;
  late final String _viewEventId;
  final ScrollController _offerStrip = ScrollController();
  double _offerStripOffset = 0;
  String? _returnOfferId;
  String? _returnCircleKey;
  int _cartCount = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _viewEventId =
        'visit-${widget.vendorId}-${DateTime.now().microsecondsSinceEpoch}';
    if (Phase04Probe.enabled) {
      Phase04Probe.selectOffer = (id) async {
        final match = _allOffers.where((item) => item['id'] == id).firstOrNull;
        if (match != null) await _selectOffer(match);
      };
      Phase04Probe.showPromo = () async {
        setState(() {
          _showingPromo = true;
          _selectedOfferId = null;
        });
        await _syncPlayer();
      };
      Phase04Probe.offers = () => _allOffers;
      Phase04Probe.activePlayers = () => _player == null ? 0 : 1;
    }
    _load(resetStage: true);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _viewTimer?.cancel();
    _offerStrip.dispose();
    _player?.dispose();
    if (Phase04Probe.enabled) {
      Phase04Probe.selectOffer = null;
      Phase04Probe.showPromo = null;
      Phase04Probe.offers = null;
      Phase04Probe.activePlayers = null;
    }
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (!_foreground) {
      _player?.pause();
      _visibleSince = null;
    } else if (!_covered) {
      _markVisible();
      _resumePlayerIfNeeded();
    }
  }

  String? _mediaUrl(dynamic raw) =>
      Endpoints.resolveMenuImageUrl(raw is String ? raw : null);

  Future<void> _load({bool resetStage = false}) async {
    if (resetStage) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final response = await ref
          .read(apiClientProvider)
          .get('/kitchen-experience/vendors/${widget.vendorId}');
      final data = Map<String, dynamic>.from(response.data as Map);
      if (!mounted) return;
      setState(() {
        _scene = data;
        _loading = false;
        final circles = _circles;
        if (circles.isNotEmpty) {
          _circleKey ??= 'all';
        }
        if (resetStage) {
          _showingPromo = true;
          _selectedOfferId = null;
        }
      });
      await _refreshCartCount();
      _markVisible();
      await _syncPlayer();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب مشهد المطبخ';
        _loading = false;
      });
    }
  }

  Future<void> _refreshCartCount() async {
    try {
      final cart = await ref.read(apiClientProvider).get('/cart');
      final items = (cart.data is Map && cart.data['items'] is List)
          ? (cart.data['items'] as List)
          : <dynamic>[];
      var count = 0;
      for (final item in items) {
        if (item is Map && item['quantity'] is num) {
          count += (item['quantity'] as num).toInt();
        }
      }
      if (mounted) setState(() => _cartCount = count);
    } catch (_) {
      // الزائر بلا سلة حتى يسجّل الدخول.
    }
  }

  List<Map<String, dynamic>> get _circles {
    final raw = _scene?['circles'];
    if (raw is! List) return [];
    return raw.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  List<Map<String, dynamic>> get _allOffers {
    final offers = <Map<String, dynamic>>[];
    final seen = <String>{};
    for (final circle in _circles) {
      final raw = circle['offers'];
      if (raw is! List) continue;
      for (final item in raw) {
        final offer = Map<String, dynamic>.from(item as Map);
        final id = '${offer['eventOfferId'] ?? offer['id'] ?? ''}';
        if (id.isEmpty || !seen.add(id)) continue;
        offers.add(offer);
      }
    }
    return offers;
  }

  List<Map<String, dynamic>> get _offers {
    if (_circleKey == 'all') return _allOffers;
    final circle = _circles.cast<Map<String, dynamic>?>().firstWhere(
          (item) => item?['key'] == _circleKey,
          orElse: () => null,
        );
    final raw = circle?['offers'];
    if (raw is! List) return [];
    return raw.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  Map<String, dynamic>? get _selected {
    if (_selectedOfferId == null) return null;
    for (final offer in _allOffers) {
      if (offer['id'] == _selectedOfferId) return offer;
    }
    return null;
  }

  Map<String, dynamic>? get _promo {
    final raw = _scene?['promo'];
    if (raw is Map) return Map<String, dynamic>.from(raw);
    return null;
  }

  Map<String, dynamic>? get _fallbackCover {
    if (_promo != null) return _promo;
    if (_offers.isNotEmpty) return _offers.first;
    if (_allOffers.isNotEmpty) return _allOffers.first;
    return null;
  }

  Map<String, dynamic>? get _stage =>
      _showingPromo ? (_promo ?? _fallbackCover) : (_selected ?? _fallbackCover);

  List<String> _gallery(Map<String, dynamic>? offer) {
    if (offer == null) return const [];
    final raw = offer['galleryImages'];
    final urls = <String>{};
    for (final value in [offer['image'], if (raw is List) ...raw]) {
      final url = _mediaUrl(value);
      if (url != null && url.isNotEmpty) urls.add(url);
      if (urls.length == 10) break;
    }
    return urls.toList(growable: false);
  }

  bool get _canPlay => !_covered && _foreground && !_photosActive && !_pausedByUser;

  void _markVisible() {
    if (_viewSent || !_foreground || _covered) return;
    _visibleSince ??= DateTime.now();
    _viewTimer?.cancel();
    _viewTimer = Timer(const Duration(milliseconds: 2100), _recordQualifiedView);
  }

  Future<void> _recordQualifiedView() async {
    if (_viewSent || !_foreground || _covered || _visibleSince == null) return;
    final playedMs = DateTime.now().difference(_visibleSince!).inMilliseconds;
    if (playedMs < 2000) return;
    _viewSent = true;
    try {
      final response = await ref.read(apiClientProvider).post(
        '/kitchen-experience/views',
        data: {
          'eventId': _viewEventId,
          'vendorId': widget.vendorId,
          'targetType': 'kitchen',
          'targetId': widget.vendorId,
          'playedMs': playedMs,
          'visible': true,
          'preload': false,
          'background': false,
        },
      );
      final data = response.data;
      if (!mounted || data is! Map || data['views'] == null) return;
      setState(() {
        _scene = {...?_scene, 'views': data['views']};
      });
    } catch (_) {
      _viewSent = false;
    }
  }

  Future<void> _disposePlayer() async {
    final previous = _player;
    _player = null;
    _playerUrl = null;
    if (previous != null) {
      await previous.pause();
      await previous.dispose();
    }
  }

  Future<void> _syncPlayer() async {
    final generation = ++_playerGeneration;
    final clip = _stage?['clip'];
    final url = clip is Map ? _mediaUrl(clip['playbackUrl']) : null;
    if (url == null || url.isEmpty) {
      await _disposePlayer();
      if (mounted && generation == _playerGeneration) setState(() {});
      return;
    }
    if (_playerUrl == url && _player != null) {
      await _resumePlayerIfNeeded();
      return;
    }
    await _disposePlayer();
    if (!mounted || generation != _playerGeneration) return;
    _playerUrl = url;
    _playerFailed = false;
    final controller = VideoPlayerController.networkUrl(Uri.parse(url));
    try {
      await controller.initialize();
      if (!mounted || generation != _playerGeneration) {
        await controller.dispose();
        return;
      }
      await controller.setLooping(true);
      await controller.setVolume(_muted ? 0 : 1);
      if (_clipPosition > Duration.zero) {
        await controller.seekTo(_clipPosition);
      }
      if (!mounted || generation != _playerGeneration) {
        await controller.dispose();
        return;
      }
      setState(() => _player = controller);
      controller.addListener(() {
        if (!Phase04Probe.enabled) return;
        if (controller.value.isInitialized &&
            controller.value.position > Duration.zero) {
          Phase04Probe.mark('video-frame', {
            'url': url,
            'positionMs': controller.value.position.inMilliseconds,
            'width': controller.value.size.width,
            'height': controller.value.size.height,
          });
        }
      });
      if (_canPlay) await controller.play();
    } catch (_) {
      if (!mounted || generation != _playerGeneration) return;
      _player = null;
      await controller.dispose();
      if (mounted && generation == _playerGeneration) setState(() => _playerFailed = true);
    }
  }

  Future<void> _resumePlayerIfNeeded() async {
    final player = _player;
    if (player == null || !_canPlay) return;
    await player.setVolume(_muted ? 0 : 1);
    if (mounted && identical(_player, player) && _canPlay) await player.play();
  }

  Future<void> _togglePlayback() async {
    final player = _player;
    if (player == null) return;
    _pausedByUser = player.value.isPlaying;
    if (_pausedByUser) {
      await player.pause();
    } else {
      await player.play();
    }
    if (mounted) setState(() {});
  }

  Future<void> _selectOffer(Map<String, dynamic> offer, {String? circleKey}) async {
    final changed = _showingPromo || _selectedOfferId != offer['id'];
    if (changed) {
      _clipPosition = Duration.zero;
      _imageIndex = 0;
      _imageZoomed = false;
      _photosActive = false;
      _pausedByUser = false;
    }
    setState(() {
      if (circleKey != null) _circleKey = circleKey;
      _showingPromo = false;
      _selectedOfferId = offer['id'] as String?;
      if (_selectedOfferId != null) {
        if (_circleKey != null) _lastOfferByCircle[_circleKey!] = _selectedOfferId!;
        final ownCircle = offer['circleKey'];
        if (ownCircle is String) _lastOfferByCircle[ownCircle] = _selectedOfferId!;
      }
      _quantity = 1;
      if (_pendingOfferId != null && _pendingOfferId != _selectedOfferId) {
        _pendingIdempotencyKey = null;
        _pendingOfferId = null;
      }
    });
    await _syncPlayer();
  }

  void _rememberStrip() {
    final key = _circleKey;
    if (_offerStrip.hasClients && key != null) _stripOffsets[key] = _offerStrip.offset;
  }

  void _restoreStrip(String? key, String? id) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || key != _circleKey || id != _selectedOfferId || !_offerStrip.hasClients) return;
      final position = _offerStrip.position;
      final index = _offers.indexWhere((item) => item['id'] == id);
      var offset = _stripOffsets[key] ?? 0;
      if (index >= 0) {
        final start = index * _OfferCircle.extent;
        final end = start + _OfferCircle.extent;
        if (start < offset) offset = start;
        if (end > offset + position.viewportDimension) offset = end - position.viewportDimension;
      }
      _offerStrip.jumpTo(offset.clamp(0.0, position.maxScrollExtent).toDouble());
    });
  }

  Future<void> _chooseCategory(String key) async {
    if (_circleKey == key && !_showingPromo) return;
    _rememberStrip();
    setState(() => _circleKey = key);
    final items = _offers;
    if (items.isEmpty) {
      setState(() {
        _selectedOfferId = null;
        _showingPromo = true;
        _photosActive = false;
        _imageIndex = 0;
        _clipPosition = Duration.zero;
      });
      await _syncPlayer();
      return;
    }
    final remembered = _lastOfferByCircle[key];
    final next = items.firstWhere((item) => item['id'] == remembered, orElse: () => items.first);
    final operation = _selectOffer(next, circleKey: key);
    _restoreStrip(key, next['id'] as String?);
    await operation;
  }

  Future<void> _openSuggestion() async {
    final suggestion = _suggestion;
    if (suggestion == null || suggestion['id'] == null) return;
    _returnOfferId = _selectedOfferId;
    _returnCircleKey = _circleKey;
    String? circleKey = suggestion['circleKey'] as String?;
    Map<String, dynamic>? match;
    for (final offer in _allOffers) {
      if (offer['id'] == suggestion['id']) {
        match = offer;
        circleKey = offer['circleKey'] as String? ?? circleKey;
      }
    }
    match ??= {
      'id': suggestion['id'],
      'name': suggestion['name'],
      'priceHalalas': suggestion['priceHalalas'],
      'saleUnit': suggestion['saleUnit'],
      'image': suggestion['image'],
      'isAvailable': suggestion['isAvailable'] ?? true,
      'action': 'add_to_cart',
      'circleKey': circleKey,
    };
    _rememberStrip();
    final operation = _selectOffer(match, circleKey: circleKey);
    _restoreStrip(circleKey, match['id'] as String?);
    await operation;
  }

  Future<void> _like() async {
    final ok = await requireCustomerAuth(context, ref);
    if (!ok || !mounted) return;
    final response = await ref.read(apiClientProvider).post(
      '/kitchen-experience/likes',
      data: {
        'vendorId': widget.vendorId,
        'targetType': 'kitchen',
        'targetId': widget.vendorId,
      },
    );
    final data = Map<String, dynamic>.from(response.data as Map);
    if (!mounted) return;
    setState(() {
      _scene = {
        ...?_scene,
        'liked': data['liked'],
        'likes': data['likes'],
      };
    });
  }

  String _shareUrl() {
    final fromApi = _scene?['shareUrl'] as String?;
    if (fromApi != null && fromApi.startsWith('http')) return fromApi;
    final path = _scene?['sharePath'] as String? ?? '/k/${widget.vendorId}';
    if (path.startsWith('http')) return path;
    return '${Endpoints.publicOrigin}$path';
  }

  Future<void> _share() async {
    final url = _shareUrl();
    await Clipboard.setData(ClipboardData(text: url));
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('رابط المطبخ', style: TextStyles.titleMedium),
                const SizedBox(height: 8),
                SelectableText(url, textDirection: TextDirection.ltr),
                const SizedBox(height: 12),
                SvgPicture.network(
                  '${Endpoints.publicOrigin}/k/${_scene?['slug'] ?? widget.vendorId}/qr.svg',
                  width: 180,
                  height: 180,
                  semanticsLabel: 'رمز مشاركة المطبخ',
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () async {
                    await SharePlus.instance.share(
                      ShareParams(text: url, subject: _scene?['name'] as String? ?? 'مطبخ'),
                    );
                  },
                  child: const Text('مشاركة النظام'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Future<void> _addSelected() async {
    if (_adding) return;
    setState(() => _adding = true);
    try {
      await _addSelectedOnce();
    } finally {
      if (mounted) setState(() => _adding = false);
    }
  }

  Future<void> _addSelectedOnce() async {
    final offer = _selected;
    if (offer == null) return;
    final ok = await requireCustomerAuth(context, ref);
    if (!ok || !mounted) return;
    await _load();
    final fresh = _selected;
    if (fresh == null || fresh['id'] != offer['id'] || fresh['action'] != 'add_to_cart') {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تغيّر السعر أو التوفر. راجع العرض قبل الإضافة')),
      );
      return;
    }
    if (!mounted) return;
    final storage = ref.read(localStorageProvider);
    final storedKey = await storage.getString('cart_add_key_${fresh['id']}');
    if (_pendingOfferId != fresh['id'] || _pendingIdempotencyKey == null) {
      _pendingIdempotencyKey = storedKey ??
          'add-${fresh['id']}-${DateTime.now().millisecondsSinceEpoch}';
      _pendingOfferId = fresh['id'] as String?;
      await storage.saveString('cart_add_key_${fresh['id']}', _pendingIdempotencyKey!);
    }
    try {
      await ref.read(apiClientProvider).post(
        '/cart/add',
        data: {
          'menuItemId': fresh['id'],
          'quantity': _quantity,
          'idempotencyKey': _pendingIdempotencyKey,
        },
      );
      await storage.saveBool('kitchen_experience_cart', true);
      await storage.remove('cart_add_key_${fresh['id']}');
      _pendingIdempotencyKey = null;
      _pendingOfferId = null;
      await _refreshCartCount();
      String? suggestionError;
      Map<String, dynamic>? suggestion;
      try {
        final cart = await ref.read(apiClientProvider).get('/cart');
        final items = (cart.data is Map && cart.data['items'] is List)
            ? (cart.data['items'] as List)
            : <dynamic>[];
        final ids = items
            .map((item) => item is Map ? item['menuItem'] : null)
            .whereType<Map>()
            .map((item) => item['id'])
            .whereType<String>()
            .join(',');
        final response = await ref.read(apiClientProvider).get(
          '/kitchen-experience/vendors/${widget.vendorId}/recommendation',
          queryParameters: {'itemIds': ids},
        );
        suggestion = response.data is Map
            ? Map<String, dynamic>.from(
                (response.data['suggestion'] as Map?) ?? {},
              )
            : null;
        if (suggestion != null && suggestion['id'] == null) suggestion = null;
      } catch (_) {
        suggestionError = 'أُضيفت الوجبة، وتعذّر جلب اقتراح الإكمال';
      }
      if (!mounted) return;
      setState(() {
        _suggestion = suggestion;
        _suggestionError = suggestionError;
      });
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('لم تُضف الوجبة: $error')),
      );
    }
  }

  Future<void> _openBooking() async {
    final ok = await requireCustomerAuth(context, ref);
    if (!ok || !mounted) return;
    await _load();
    if (!mounted) return;
    final category = _scene?['providerCategory'] as String?;
    final offer = _selected;
    final bookingTarget = offer?['bookingTarget'] as String?;
    final buffetBooking = bookingTarget == 'private_event' ||
        offer?['circleKey'] == 'buffets' ||
        category == ProviderCategories.privateEvents;
    if (buffetBooking) {
      final offerId = _selectedOfferId;
      final query = offerId == null ? '' : '?offerId=$offerId';
      context.push('${RouteNames.requestPrivateEvent}/${widget.vendorId}$query');
      return;
    }
    final dish = _selectedOfferId;
    final query = [
      if (category != null) 'category=$category',
      if (dish != null) 'dish=$dish',
    ].join('&');
    context.push('${RouteNames.requestChef}/${widget.vendorId}?$query');
  }

  Future<void> _openMedia({required bool photos}) async {
    final offer = _stage;
    if (offer == null) return;
    _clipPosition = _player?.value.position ?? _clipPosition;
    _muted = (_player?.value.volume ?? (_muted ? 0 : 1)) == 0;
    await _player?.setVolume(0);
    if (_offerStrip.hasClients) _offerStripOffset = _offerStrip.offset;
    await _player?.pause();
    if (!mounted) return;
    setState(() => _covered = true);
    final images = _gallery(offer);
    final clip = offer['clip'];
    Map<String, dynamic>? lastState;
    final explicitResult = await Navigator.of(context).push<Map<String, dynamic>>(
      MaterialPageRoute(
        builder: (_) => _MediaViewer(
          title: offer['name'] as String? ?? '',
          images: images,
          clipUrl: photos ? null : (clip is Map ? _mediaUrl(clip['playbackUrl']) : null),
          startAt: _clipPosition,
          muted: _muted,
          startIndex: _imageIndex,
          startZoomed: _imageZoomed,
          onLeaving: (value) => lastState = value,
        ),
      ),
    );
    if (!mounted) return;
    setState(() {
      _covered = false;
      final result = explicitResult ?? lastState;
      if (result != null) {
        _clipPosition = Duration(milliseconds: result['positionMs'] as int? ?? 0);
        _muted = result['muted'] == true;
        if (photos) {
          _photosActive = true;
          _imageIndex = result['index'] as int? ?? _imageIndex;
          _imageZoomed = result['zoomed'] == true;
        }
      }
    });
    if (_offerStrip.hasClients) {
      _offerStrip.jumpTo(_offerStripOffset.clamp(0, _offerStrip.position.maxScrollExtent));
    }
    _markVisible();
    if (!photos) await _player?.seekTo(_clipPosition);
    if (_photosActive) {
      await _player?.pause();
    } else {
      await _resumePlayerIfNeeded();
    }
  }

  bool _hasClip(Map<String, dynamic>? offer) {
    final clip = offer?['clip'];
    return clip is Map && _mediaUrl(clip['playbackUrl']) != null;
  }

  String _priceLabel(Map<String, dynamic>? offer) {
    final price = offer?['priceHalalas'];
    final unit = offer?['saleUnit'] as String?;
    if (price is! num) return '';
    return Formatters.offerPrice(price, unit);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: LoadingView());
    if (_error != null || _scene == null) {
      return Scaffold(body: ErrorState(message: _error ?? 'لا توجد بيانات', onRetry: () => _load(resetStage: true)));
    }
    if (_scene!['enabled'] != true) {
      return Scaffold(
        appBar: AppBar(title: const Text('المطبخ')),
        body: const Center(child: Text('تجربة المشهد غير مفعّلة لهذا المطبخ')),
      );
    }
    if (_scene!['suspended'] == true) {
      return Scaffold(
        appBar: AppBar(title: Text(_scene!['name'] as String? ?? 'المطبخ')),
        body: const Center(child: Text('هذا المطبخ موقوف ولا يستقبل طلبات جديدة')),
      );
    }

    final offer = _showingPromo ? null : _selected;
    if (Phase04Probe.enabled && !_loading && _scene != null) {
      Phase04Probe.mark('scene-built', {
        'promo': _showingPromo,
        'name': _showingPromo ? (_promo?['name'] ?? 'برومو المطبخ') : (offer?['name'] ?? ''),
        'price': _priceLabel(offer),
        'action': offer?['action'],
        'actionLabel': offer?['actionLabel'],
        'offerId': offer?['id'],
      });
    }
    final stage = _stage;
    final visibleOffers = _offers;
    final photos = _gallery(stage);
    final hasClip = _hasClip(stage);
    final clipSlots = hasClip ? 1 : 0;
    final photoIndex = photos.isEmpty ? 0 : _imageIndex.clamp(0, photos.length - 1);
    final page = hasClip && (!_photosActive || photos.isEmpty) ? 0 : photoIndex + clipSlots;
    final avatarUrl = _mediaUrl(_scene!['avatar']);
    final stageKey = '${_showingPromo ? 'promo' : 'offer'}:${stage?['id']}';

    void changePage(int index) {
      final showPhoto = index >= clipSlots && photos.isNotEmpty;
      final photo = showPhoto ? index - clipSlots : 0;
      if (_photosActive == showPhoto && _imageIndex == photo) return;
      setState(() {
        _photosActive = showPhoto;
        _imageIndex = photo;
        _imageZoomed = false;
      });
      if (showPhoto) {
        _player?.pause();
      } else {
        _resumePlayerIfNeeded();
      }
    }

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        fit: StackFit.expand,
        children: [
          if (photos.isNotEmpty || hasClip)
            _PagedMedia(
              key: ValueKey(stageKey),
              page: page,
              count: photos.length + clipSlots,
              onChanged: changePage,
              itemBuilder: (_, index) {
                final video = hasClip && index == 0;
                return GestureDetector(
                  onTap: () => _openMedia(photos: !video),
                  child: video
                      ? _stageMedia(stage)
                      : _DishPhoto(url: photos[index - clipSlots], fit: BoxFit.cover),
                );
              },
            )
          else
            _stageFallback(stage),
          const IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter, end: Alignment.bottomCenter,
                  colors: [Color(0x77000000), Colors.transparent, Color(0x22000000), Color(0xCC000000)],
                  stops: [0, 0.20, 0.55, 1],
                ),
              ),
            ),
          ),
          SafeArea(
            minimum: const EdgeInsets.symmetric(horizontal: 8),
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: InkWell(
                          onTap: () {
                            setState(() {
                              _showingPromo = true;
                              _selectedOfferId = null;
                              _clipPosition = Duration.zero;
                              _photosActive = false;
                              _imageIndex = 0;
                              _imageZoomed = false;
                              _pausedByUser = false;
                            });
                            _syncPlayer();
                          },
                          child: Row(children: [
                            CircleAvatar(
                              radius: 16, backgroundColor: Colors.black45,
                              backgroundImage: avatarUrl == null ? null : NetworkImage(avatarUrl),
                              child: avatarUrl == null ? const Icon(Icons.storefront, color: Colors.white, size: 18) : null,
                            ),
                            const SizedBox(width: 6),
                            Flexible(
                              child: Text(
                                _scene!['name'] as String? ?? 'المطبخ',
                                maxLines: 1, overflow: TextOverflow.ellipsis,
                                style: TextStyles.titleMedium.copyWith(color: Colors.white),
                              ),
                            ),
                          ],),
                        ),
                      ),
                      _SideStat(
                        icon: _scene!['liked'] == true ? Icons.favorite : Icons.favorite_border,
                        label: '${_scene!['likes'] ?? 0}', hint: 'الإعجاب بالمطبخ',
                        color: _scene!['liked'] == true ? const Color(0xFFFF8195) : Colors.white,
                        onTap: _like,
                      ),
                      _SideStat(icon: Icons.visibility_outlined, label: '${_scene!['views'] ?? 0}', hint: 'زيارات المطبخ'),
                      if (hasClip && !_photosActive && _player != null)
                        _RoundIcon(
                          tooltip: _player!.value.isPlaying ? 'إيقاف مؤقت' : 'تشغيل',
                          onPressed: _togglePlayback,
                          child: Icon(_player!.value.isPlaying ? Icons.pause : Icons.play_arrow, size: 19, color: Colors.white),
                        ),
                    ],
                  ),
                ),
                if (!_showingPromo && photos.isNotEmpty)
                  _PhotoDots(count: photos.length, activePhoto: page < clipSlots ? null : photoIndex, hasClip: hasClip, onPage: changePage),
                Expanded(
                  child: Align(
                    alignment: Alignment.bottomCenter,
                    child: SingleChildScrollView(
                      primary: false,
                      hitTestBehavior: HitTestBehavior.deferToChild,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Row(
                            textDirection: TextDirection.ltr,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Expanded(child: _details(offer)),
                              const SizedBox(width: 8),
                              Column(mainAxisSize: MainAxisSize.min, children: [
                                _RoundIcon(
                                  tooltip: 'رمز المطبخ ومشاركته', onPressed: _share,
                                  child: const Icon(Icons.qr_code_2, size: 19, color: Colors.white),
                                ),
                                _RoundIcon(
                                  tooltip: 'السلة · $_cartCount', onPressed: () async {
                                    await context.push('${RouteNames.cart}?experience=1');
                                    if (mounted) await _refreshCartCount();
                                  },
                                  child: Badge(
                                    isLabelVisible: _cartCount > 0,
                                    label: Text('$_cartCount'),
                                    child: const Icon(Icons.shopping_bag_outlined, size: 19, color: Colors.white),
                                  ),
                                ),
                                if (photos.isNotEmpty)
                                  _RoundIcon(tooltip: 'صور الطبق', onPressed: () => _openMedia(photos: true),
                                      child: const Icon(Icons.photo_library_outlined, size: 19, color: Colors.white),),
                                if (hasClip)
                                  _RoundIcon(tooltip: 'عرض المقطع كاملًا', onPressed: () => _openMedia(photos: false),
                                      child: const Icon(Icons.ondemand_video_outlined, size: 19, color: Colors.white),),
                                if (offer?['action'] == 'add_to_cart')
                                  Padding(
                                    padding: const EdgeInsets.only(top: 4, bottom: 3),
                                    child: _AddButton(
                                      busy: _adding,
                                      onTap: _adding || offer?['isAvailable'] != true ? null : _addSelected,
                                      label: 'أضف ${offer?['name'] ?? 'الطبق'} للسلة',
                                    ),
                                  ),
                              ],),
                            ],
                          ),
                          const SizedBox(height: 6),
                          if (visibleOffers.isNotEmpty)
                            SizedBox(
                              height: 122 + MediaQuery.textScalerOf(context).scale(13),
                              child: ListView.builder(
                                controller: _offerStrip,
                                scrollDirection: Axis.horizontal,
                                itemCount: visibleOffers.length,
                                itemExtent: _OfferCircle.extent,
                                itemBuilder: (_, i) {
                                  final item = visibleOffers[i];
                                  return _OfferCircle(
                                    offerId: item['id'] as String?,
                                    name: item['name'] as String? ?? '',
                                    imageUrl: _mediaUrl(item['image']),
                                    selected: item['id'] == _selectedOfferId,
                                    onTap: () => _selectOffer(item),
                                  );
                                },
                              ),
                            ),
                          const SizedBox(height: 4),
                          SizedBox(
                            height: 56,
                            child: ListView(
                              scrollDirection: Axis.horizontal,
                              children: [
                                _CategoryChip(label: 'الكل', iconKey: 'all', selected: _circleKey == 'all', onTap: () => _chooseCategory('all')),
                                for (final circle in _circles)
                                  if (circle['key'] is String)
                                    _CategoryChip(
                                      label: circle['nameAr'] as String? ?? '',
                                      iconKey: circle['key'] as String,
                                      selected: circle['key'] == _circleKey,
                                      onTap: () => _chooseCategory(circle['key'] as String),
                                    ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _details(Map<String, dynamic>? offer) {
    final name = _showingPromo ? (_promo?['name'] ?? 'برومو المطبخ') : (offer?['name'] ?? '');
    final action = offer?['action'];
    final ingredients = offer?['ingredients'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (_suggestion != null && _selectedOfferId != _suggestion!['id'])
          _SuggestionChip(suggestion: _suggestion!, imageUrl: _mediaUrl(_suggestion!['image']), onTap: _openSuggestion),
        if (_suggestionError != null)
          Text(_suggestionError!, style: const TextStyle(color: Colors.white)),
        Text('$name', maxLines: 2, overflow: TextOverflow.ellipsis,
            style: const TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.bold),),
        if (_priceLabel(offer).isNotEmpty)
          Text(_priceLabel(offer), style: const TextStyle(color: Colors.white)),
        if (ingredients is String && ingredients.trim().isNotEmpty)
          Text(ingredients, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70)),
        if (offer?['mediaMissing'] == true)
          Text(offer?['mediaLabel'] as String? ?? 'لا توجد صور لهذه الباقة', style: const TextStyle(color: Colors.white70)),
        if (offer != null && offer['isAvailable'] != true)
          const Text('هذا العرض غير متاح الآن', style: TextStyle(color: Colors.white)),
        if (action == 'request_quote' || action == 'book')
          FilledButton(
            onPressed: offer?['isAvailable'] == true ? _openBooking : null,
            child: Text(offer?['isAvailable'] == true ? (offer?['actionLabel'] as String? ?? 'احجز') : 'غير متاح'),
          )
        else if (action == 'view_work')
          TextButton(onPressed: () => _openMedia(photos: !_hasClip(offer)), child: const Text('شاهد العمل', style: TextStyle(color: Colors.white))),
        if (_returnOfferId != null && _selectedOfferId != _returnOfferId)
          TextButton(
            onPressed: () {
              final previous = _allOffers.where((item) => item['id'] == _returnOfferId).firstOrNull;
              if (previous == null) return;
              _rememberStrip();
              _selectOffer(previous, circleKey: _returnCircleKey);
              _restoreStrip(_returnCircleKey, _returnOfferId);
            },
            child: const Text('الرجوع إلى الصنف السابق', style: TextStyle(color: Colors.white)),
          ),
      ],
    );
  }

  Widget _stageMedia(Map<String, dynamic>? stage) {
    final player = _player;
    final image = _mediaUrl(stage?['image']) ??
        (stage?['clip'] is Map ? _mediaUrl(stage!['clip']['thumbnailUrl']) : null);
    if (player != null && player.value.isInitialized && !_playerFailed) {
      return FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(
          width: player.value.size.width == 0 ? 9 : player.value.size.width,
          height: player.value.size.height == 0 ? 16 : player.value.size.height,
          child: VideoPlayer(player),
        ),
      );
    }
    if (image != null) {
      return Image.network(
        image,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
        frameBuilder: (context, child, frame, sync) {
          if (frame != null) {
            Phase04Probe.mark('cover-frame', {'url': image, 'sync': sync});
          }
          return child;
        },
        errorBuilder: (_, __, ___) => _stageFallback(stage),
      );
    }
    return _stageFallback(stage);
  }

  Widget _stageFallback(Map<String, dynamic>? stage) {
    return ColoredBox(
      color: Colors.black,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _playerFailed
                  ? 'تعذّر تشغيل المقطع. يُعرض الغلاف عند توفره.'
                  : (stage?['name'] as String? ?? _scene?['name'] as String? ?? 'مشهد المطبخ'),
              style: const TextStyle(color: Colors.white, fontSize: 22),
              textAlign: TextAlign.center,
            ),
            if (_playerFailed)
              TextButton(
                onPressed: () => _syncPlayer(),
                child: const Text('إعادة المحاولة'),
              ),
          ],
        ),
      ),
    );
  }
}

class _RoundIcon extends StatelessWidget {
  const _RoundIcon({required this.child, required this.onPressed, required this.tooltip});
  final Widget child;
  final VoidCallback onPressed;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true, label: tooltip,
      child: Tooltip(
        message: tooltip, excludeFromSemantics: true,
        child: Material(
          type: MaterialType.transparency,
          child: InkResponse(
            onTap: onPressed, radius: 23,
            child: SizedBox.square(
              dimension: 44,
              child: Center(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: const Color(0x99000000), shape: BoxShape.circle,
                    border: Border.all(color: Colors.white24),
                  ),
                  child: SizedBox.square(dimension: 34, child: Center(child: child)),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AddButton extends StatelessWidget {
  const _AddButton({required this.label, required this.onTap, required this.busy});
  final String label;
  final VoidCallback? onTap;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final accent = Theme.of(context).colorScheme.primary;
    return Semantics(
      button: true, enabled: onTap != null, label: busy ? 'جارٍ الإضافة' : label,
      child: Tooltip(
        message: label, excludeFromSemantics: true,
        child: DecoratedBox(
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            boxShadow: [if (onTap != null) BoxShadow(color: accent.withValues(alpha: 0.64), blurRadius: 15, spreadRadius: 2)],
          ),
          child: Material(
            color: onTap != null || busy ? accent : Colors.grey.shade700,
            shape: const CircleBorder(), clipBehavior: Clip.antiAlias,
            child: InkWell(onTap: onTap, customBorder: const CircleBorder(), child: SizedBox.square(
              dimension: 62,
              child: Center(child: busy
                  ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                  : Icon(Icons.add_shopping_cart_rounded, size: 28, color: Theme.of(context).colorScheme.onPrimary),),
            ),),
          ),
        ),
      ),
    );
  }
}

class _SideStat extends StatelessWidget {
  const _SideStat({required this.icon, required this.label, required this.hint, this.color = Colors.white, this.onTap});
  final IconData icon;
  final String label;
  final String hint;
  final Color color;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: '$hint · $label', button: onTap != null,
      child: Tooltip(
        message: hint, excludeFromSemantics: true,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque, onTap: onTap,
          child: ExcludeSemantics(
            child: ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
              child: Column(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(icon, color: color, size: 20),
                Text(label, style: const TextStyle(color: Colors.white, fontSize: 11)),
              ],),
            ),
          ),
        ),
      ),
    );
  }
}

class _OfferCircle extends StatelessWidget {
  const _OfferCircle({required this.offerId, required this.name, required this.selected, required this.onTap, this.imageUrl});
  static const diameter = 112.0;
  static const extent = 124.0;
  final String? offerId;
  final String name;
  final String? imageUrl;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final accent = Theme.of(context).colorScheme.primary;
    return Semantics(
      key: ValueKey('dish-id:$offerId'), selected: selected, button: true, label: name,
      child: InkWell(
        onTap: onTap,
        child: ExcludeSemantics(
          child: Column(children: [
            Container(
              width: diameter, height: diameter,
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(
                shape: BoxShape.circle, color: Colors.black38,
                border: Border.all(color: selected ? accent : Colors.white70, width: selected ? 3 : 1),
              ),
              child: ClipOval(
                child: imageUrl == null ? const Icon(Icons.restaurant, color: Colors.white54) :
                    Image.network(imageUrl!, fit: BoxFit.cover, cacheWidth: (diameter * MediaQuery.devicePixelRatioOf(context)).round(),
                      errorBuilder: (_, __, ___) => const Icon(Icons.restaurant, color: Colors.white54),),
              ),
            ),
            const SizedBox(height: 3),
            Text(name, maxLines: 1, overflow: TextOverflow.ellipsis,
                style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: selected ? FontWeight.bold : FontWeight.normal),),
          ],),
        ),
      ),
    );
  }
}

class _CategoryChip extends StatelessWidget {
  const _CategoryChip({required this.label, required this.iconKey, required this.selected, required this.onTap});
  final String label;
  final String iconKey;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      key: ValueKey('category:$iconKey'), selected: selected, label: label, button: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 3),
        child: Material(
          color: selected ? colors.primary : const Color(0xA6000000),
          shape: CircleBorder(side: BorderSide(color: selected ? colors.primary : Colors.white38)),
          child: InkWell(
            customBorder: const CircleBorder(), onTap: onTap,
            child: SizedBox.square(
              dimension: 54,
              child: Padding(
                padding: const EdgeInsets.all(4),
                child: FittedBox(fit: BoxFit.scaleDown,
                  child: SizedBox(width: 47, child: Text(label, maxLines: 3, textAlign: TextAlign.center,
                    style: TextStyle(color: selected ? colors.onPrimary : Colors.white, fontSize: 11, height: 1.12,
                      fontWeight: selected ? FontWeight.bold : FontWeight.w500,),),),),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PagedMedia extends StatefulWidget {
  const _PagedMedia({super.key, required this.page, required this.count, required this.onChanged, required this.itemBuilder, this.inViewer = false});
  final int page;
  final int count;
  final ValueChanged<int> onChanged;
  final IndexedWidgetBuilder itemBuilder;
  final bool inViewer;

  @override
  State<_PagedMedia> createState() => _PagedMediaState();
}

class _PagedMediaState extends State<_PagedMedia> {
  late final PageController _pages;

  @override
  void initState() {
    super.initState();
    _pages = PageController(initialPage: widget.page, keepPage: false);
  }

  @override
  void didUpdateWidget(_PagedMedia oldWidget) {
    super.didUpdateWidget(oldWidget);
    final target = widget.page;
    if (target == oldWidget.page || !_pages.hasClients || _pages.page?.round() == target) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _pages.hasClients && widget.page == target && _pages.page?.round() != target) {
        _pages.jumpToPage(target);
      }
    });
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return PageView.builder(
      key: ValueKey(widget.inViewer ? 'viewer-media-pages' : 'scene-media-pages'),
      controller: _pages, itemCount: widget.count, itemBuilder: widget.itemBuilder,
      allowImplicitScrolling: true, onPageChanged: widget.onChanged,
    );
  }
}

class _PhotoDots extends StatelessWidget {
  const _PhotoDots({required this.count, required this.activePhoto, required this.hasClip, required this.onPage});
  final int count;
  final int? activePhoto;
  final bool hasClip;
  final ValueChanged<int> onPage;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      key: const ValueKey('dish-photo-indicator'),
      label: activePhoto == null ? 'مقطع الطبق · $count صور' : 'الصورة ${activePhoto! + 1} من $count',
      child: Material(
        color: const Color(0x80000000), borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            if (hasClip)
              InkWell(onTap: () => onPage(0), child: SizedBox(width: 22, height: 26,
                child: Icon(Icons.play_arrow, size: 14, color: activePhoto == null ? Colors.white : Colors.white60,
                    semanticLabel: 'مقطع الطبق',),),),
            for (var i = 0; i < count; i++)
              Semantics(button: true, label: 'الصورة ${i + 1}', selected: i == activePhoto,
                child: InkWell(
                  onTap: () => onPage(i + (hasClip ? 1 : 0)),
                  child: SizedBox(width: 20, height: 26, child: Center(
                    child: Container(
                      width: i == activePhoto ? 10 : 5, height: 5,
                      decoration: BoxDecoration(color: i == activePhoto ? Colors.white : Colors.white60,
                          borderRadius: BorderRadius.circular(4),),
                    ),
                  ),),
                ),
              ),
          ],),
        ),
      ),
    );
  }
}

class _DishPhoto extends StatelessWidget {
  const _DishPhoto({required this.url, required this.fit});
  final String url;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    return SizedBox.expand(child: Image.network(url, fit: fit, errorBuilder: (_, __, ___) => const Center(
      child: Text('تعذّر عرض الصورة', style: TextStyle(color: Colors.white)),
    ),),);
  }
}

class _SuggestionChip extends StatelessWidget {
  const _SuggestionChip({required this.suggestion, required this.onTap, this.imageUrl});
  final Map<String, dynamic> suggestion;
  final String? imageUrl;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.black54,
      borderRadius: BorderRadius.circular(24),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(24),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircleAvatar(
                radius: 14,
                backgroundImage: imageUrl == null ? null : NetworkImage(imageUrl!),
              ),
              const SizedBox(width: 8),
              Text(
                'يكمل طلبك · ${suggestion['name'] ?? ''}',
                style: const TextStyle(color: Colors.white),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MediaViewer extends StatefulWidget {
  const _MediaViewer({
    required this.title,
    required this.images,
    this.clipUrl,
    required this.startAt,
    required this.muted,
    required this.startIndex,
    required this.startZoomed,
    required this.onLeaving,
  });

  final String title;
  final List<String> images;
  final String? clipUrl;
  final Duration startAt;
  final bool muted;
  final int startIndex;
  final bool startZoomed;
  final ValueChanged<Map<String, dynamic>> onLeaving;

  @override
  State<_MediaViewer> createState() => _MediaViewerState();
}

class _MediaViewerState extends State<_MediaViewer> {
  late int _index;
  late bool _zoomed;
  late bool _muted;
  late final TransformationController _transform;
  VideoPlayerController? _player;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _muted = widget.muted;
    _index = widget.images.isEmpty ? 0 : widget.startIndex.clamp(0, widget.images.length - 1);
    _zoomed = widget.startZoomed;
    _transform = TransformationController();
    if (_zoomed) _transform.value = Matrix4.diagonal3Values(2, 2, 1);
    if (widget.clipUrl != null) _openClip();
  }

  Future<void> _openClip() async {
    final controller = VideoPlayerController.networkUrl(Uri.parse(widget.clipUrl!));
    try {
      await controller.initialize();
      await controller.seekTo(widget.startAt);
      await controller.setVolume(_muted ? 0 : 1);
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() {
        _failed = false;
        _player = controller;
      });
      await controller.play();
    } catch (_) {
      if (!mounted) {
        if (_player != controller) await controller.dispose();
        return;
      }
      setState(() {
        _player = null;
        _failed = true;
      });
      await controller.dispose();
    }
  }

  @override
  void dispose() {
    _transform.dispose();
    _player?.dispose();
    super.dispose();
  }

  Map<String, dynamic> _snapshot() => {
    'index': _index, 'zoomed': _zoomed, 'muted': _muted,
    'positionMs': _player?.value.position.inMilliseconds ?? widget.startAt.inMilliseconds,
  };

  void _goToPhoto(int index) {
    if (index == _index || index < 0 || index >= widget.images.length) return;
    setState(() {
      _index = index;
      _zoomed = false;
      _transform.value = Matrix4.identity();
    });
  }

  void _toggleZoom() {
    setState(() {
      _zoomed = !_zoomed;
      _transform.value = _zoomed ? Matrix4.diagonal3Values(2, 2, 1) : Matrix4.identity();
    });
  }

  Widget _photos() {
    if (widget.images.isEmpty) {
      return const Center(child: Text('لا توجد صور', style: TextStyle(color: Colors.white)));
    }
    if (_zoomed) {
      return GestureDetector(
        onDoubleTap: _toggleZoom,
        child: InteractiveViewer(
          transformationController: _transform,
          minScale: 1, maxScale: 5,
          child: _DishPhoto(url: widget.images[_index], fit: BoxFit.contain),
        ),
      );
    }
    return _PagedMedia(
      inViewer: true,
      count: widget.images.length, page: _index, onChanged: _goToPhoto,
      itemBuilder: (_, i) => _DishPhoto(url: widget.images[i], fit: BoxFit.cover),
    );
  }

  Widget _video() {
    final player = _player;
    if (player != null && player.value.isInitialized) {
      final size = player.value.size;
      return SizedBox.expand(
        child: FittedBox(
          fit: BoxFit.cover,
          child: SizedBox(
            width: size.width == 0 ? 16 : size.width,
            height: size.height == 0 ? 9 : size.height,
            child: VideoPlayer(player),
          ),
        ),
      );
    }
    return Stack(fit: StackFit.expand, children: [
      if (widget.images.isNotEmpty) _DishPhoto(url: widget.images[_index], fit: BoxFit.cover),
      Center(child: _failed
          ? FilledButton.icon(
              icon: const Icon(Icons.refresh), label: const Text('إعادة تشغيل المقطع'),
              onPressed: () { setState(() => _failed = false); _openClip(); },
            )
          : const CircularProgressIndicator(),),
    ],);
  }

  @override
  Widget build(BuildContext context) {
    final player = _player;
    final photos = widget.clipUrl == null;
    return PopScope(
      canPop: true,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) widget.onLeaving(_snapshot());
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(fit: StackFit.expand, children: [
          photos ? _photos() : _video(),
          SafeArea(
            child: Column(children: [
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton.icon(
                  onPressed: () => Navigator.of(context).pop(_snapshot()),
                  icon: const BackButtonIcon(),
                  label: Text('رجوع إلى ${widget.title}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  style: TextButton.styleFrom(foregroundColor: Colors.white),
                ),
              ),
              if (photos && widget.images.isNotEmpty)
                _PhotoDots(count: widget.images.length, activePhoto: _index, hasClip: false, onPage: _goToPhoto),
              const Spacer(),
              if (player != null)
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  ValueListenableBuilder<VideoPlayerValue>(
                    valueListenable: player,
                    builder: (_, value, __) => _RoundIcon(
                      tooltip: value.isPlaying ? 'إيقاف مؤقت' : 'تشغيل',
                      onPressed: () { if (value.isPlaying) { player.pause(); } else { player.play(); } },
                      child: Icon(value.isPlaying ? Icons.pause : Icons.play_arrow, color: Colors.white),
                    ),
                  ),
                  _RoundIcon(
                    tooltip: _muted ? 'تشغيل الصوت' : 'كتم الصوت',
                    onPressed: () { setState(() => _muted = !_muted); player.setVolume(_muted ? 0 : 1); },
                    child: Icon(_muted ? Icons.volume_off : Icons.volume_up, color: Colors.white),
                  ),
                ],),
            ],),
          ),
        ],),
      ),
    );
  }
}
