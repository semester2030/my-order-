import 'package:vendor_app/core/network/category_scope.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:vendor_app/core/routing/route_names.dart';

import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/utils/formatters.dart';
import 'package:vendor_app/core/widgets/error_state.dart';
import 'package:vendor_app/core/widgets/loading_view.dart';

import 'offer_media_editor_screen.dart';

class KitchenWorkspaceScreen extends ConsumerStatefulWidget {
  const KitchenWorkspaceScreen({super.key, this.inMenuTab = false, this.startAdding = false});

  final bool inMenuTab;
  final bool startAdding;

  @override
  ConsumerState<KitchenWorkspaceScreen> createState() => _KitchenWorkspaceScreenState();
}

class _KitchenWorkspaceScreenState extends ConsumerState<KitchenWorkspaceScreen> {
  Map<String, dynamic>? _workspace;
  String? _error;
  bool _loading = true;
  bool _creating = false;
  final _name = TextEditingController();
  final _price = TextEditingController();
  final _unit = TextEditingController(text: 'حصة');
  final _ingredients = TextEditingController();
  String _kind = 'sale';
  String? _circleKey;
  bool _profilePromo = false;
  Map<String, dynamic>? _preview;
  Map<String, dynamic>? _buffet;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    _unit.dispose();
    _ingredients.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response = await ref.read(apiClientProvider).get('/kitchen-experience/vendor/workspace');
      final data = Map<String, dynamic>.from(response.data as Map);
      if (!mounted) return;
      final circles = (data['circles'] as List?) ?? [];
      setState(() {
        _workspace = data;
        _circleKey = circles.isEmpty ? null : (circles.first as Map)['key'] as String?;
        _kind = _defaultKind(_circleKey);
        if (ref.read(scopedCategoryProvider) != null && _price.text.isEmpty) _unit.text = _defaultUnit(_circleKey);
        _loading = false;
      });
      await _loadPreview();
      await _loadBuffet();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب مساحة المشهد';
        _loading = false;
      });
    }
  }

  Future<void> _loadBuffet() async {
    try {
      final response = await ref.read(apiClientProvider).get('/vendors/event-buffet');
      if (!mounted) return;
      setState(() => _buffet = Map<String, dynamic>.from(response.data as Map));
    } catch (_) {}
  }

  Future<void> _setBuffet(bool value) async {
    await ref.read(apiClientProvider).put('/vendors/event-buffet', data: {'offersEventBuffet': value});
    await _loadBuffet();
    if (mounted && ref.read(scopedCategoryProvider) != null) {
      await ref.read(profileNotifierProvider.notifier).loadProfile();
    }
  }

  Future<void> _save() async {
    if (_creating || _circleKey == null || _name.text.trim().isEmpty) return;
    setState(() => _creating = true);
    try {
      final response = await ref.read(apiClientProvider).post('/kitchen-experience/vendor/offers', data: {
        'name': _name.text.trim(),
        'offerKind': _kind,
        'circleKey': _circleKey,
        'saleUnit': _kind == 'showcase' ? null : _unit.text.trim(),
        'price': _kind == 'showcase' ? null : double.tryParse(_price.text.trim()),
        'ingredients': _ingredients.text.trim().isEmpty ? null : _ingredients.text.trim(),
        'isAvailable': true,
        'profilePromo': _profilePromo,
        if (ref.read(scopedCategoryProvider) != null) 'category': ref.read(scopedCategoryProvider),
      });
      if (!mounted) return;
      final created = response.data;
      _name.clear();
      _ingredients.clear();
      if (created is Map && created['id'] is String) {
        await _editMedia(Map<String, dynamic>.from(created));
      }
      if (mounted) await _load();
    } on DioException catch (error) {
      if (!mounted) return;
      final data = error.response?.data;
      final message = data is Map ? data['message'] : null;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message is String ? message : 'تعذّر حفظ العرض. أعد المحاولة.')),
      );
    } finally {
      if (mounted) setState(() => _creating = false);
    }
  }

  Future<void> _loadPreview() async {
    final vendorId = _workspace?['vendorId'] as String?;
    if (vendorId == null || _workspace?['enabled'] != true) return;
    final response = await ref.read(apiClientProvider).get('/kitchen-experience/vendors/$vendorId');
    if (!mounted || response.data is! Map) return;
    setState(() => _preview = Map<String, dynamic>.from(response.data as Map));
  }

  Future<bool> _editMedia(Map<String, dynamic> offer) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => keepScope(context, OfferMediaEditorScreen(offer: offer))),
    );
    return changed == true;
  }

  Future<void> _open(String location) async {
    final scoped = ref.read(scopedCategoryProvider) != null;
    await pushScoped(context, ref, location);
    if (scoped && mounted) await _load();
  }

  String _defaultUnit(String? key) => switch (key) {
        'packages' || 'buffets' => 'باقة',
        'cooking_options' => 'ذبيحة',
        'services' || 'hospitality' => 'خدمة',
        'grills' || 'rice' => 'صحن',
        _ => 'حصة',
      };

  Future<void> _attachMedia(Map<String, dynamic> offer) async {
    final changed = await _editMedia(offer);
    if (mounted && changed) await _load();
  }

  Future<void> _toggleAvailability(Map<String, dynamic> offer) async {
    await ref.read(apiClientProvider).post(
      '/kitchen-experience/vendor/offers/${offer['id']}/availability',
      data: {'isAvailable': offer['isAvailable'] != true},
    );
    await _load();
    await _loadPreview();
  }

  Future<void> _moveCircle(int index, int delta) async {
    final circles = List<Map<String, dynamic>>.from(
      ((_workspace?['circles'] as List?) ?? []).map((item) => Map<String, dynamic>.from(item as Map)),
    );
    final next = index + delta;
    if (next < 0 || next >= circles.length) return;
    final item = circles.removeAt(index);
    circles.insert(next, item);
    await ref.read(apiClientProvider).put(
      '/kitchen-experience/vendor/circles/order',
      data: {'keys': circles.map((circle) => circle['key']).toList()},
    );
    await _load();
  }

  String _defaultKind(String? circleKey) {
    if (circleKey == 'works') return 'showcase';
    if (circleKey == 'services' ||
        circleKey == 'packages' ||
        circleKey == 'cooking_options' ||
        circleKey == 'buffets' ||
        circleKey == 'hospitality' ||
        circleKey == 'event_extras') {
      return 'booking';
    }
    return 'sale';
  }

  Future<void> _moveOffer(int index, int delta, {required bool eventOffer}) async {
    final source = eventOffer
        ? List<Map<String, dynamic>>.from(
            ((_workspace?['eventOffers'] as List?) ?? []).map((item) => Map<String, dynamic>.from(item as Map)),
          )
        : List<Map<String, dynamic>>.from(
            ((_workspace?['offers'] as List?) ?? []).map((item) => Map<String, dynamic>.from(item as Map)),
          );
    final next = index + delta;
    if (next < 0 || next >= source.length) return;
    final item = source.removeAt(index);
    source.insert(next, item);
    await ref.read(apiClientProvider).put(
      eventOffer ? '/kitchen-experience/vendor/event-offers/order' : '/kitchen-experience/vendor/offers/order',
      data: {'ids': source.map((offer) => offer['id']).toList()},
    );
    await _load();
  }

  Future<void> _toggleCircle(Map<String, dynamic> circle) async {
    await ref.read(apiClientProvider).put(
      '/kitchen-experience/vendor/circles/${circle['key']}/published',
      data: {'published': circle['published'] != true},
    );
    await _load();
    await _loadPreview();
  }

  Future<void> _toggleEventOffer(Map<String, dynamic> offer) async {
    await ref.read(apiClientProvider).put(
      '/kitchen-experience/vendor/event-offers/${offer['id']}/active',
      data: {'isActive': offer['isActive'] != true},
    );
    await _load();
    await _loadPreview();
  }

  @override
  Widget build(BuildContext context) {
    final scoped = ref.read(scopedCategoryProvider);
    final scopedBar = scoped == null ? null : AppBar(title: Text(multiCategoryLabel(scoped)));
    if (_loading) return Scaffold(appBar: scopedBar, body: const LoadingView());
    if (_error != null) {
      return Scaffold(appBar: scopedBar, body: ErrorState(message: _error!, onRetry: _load));
    }
    final enabled = _workspace?['enabled'] == true;
    final canEdit = _workspace?['canEdit'] == true;
    final circles = ((_workspace?['circles'] as List?) ?? [])
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
    final offers = ((_workspace?['offers'] as List?) ?? [])
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
    final eventOffers = ((_workspace?['eventOffers'] as List?) ?? [])
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
    final category = _workspace?['providerCategory'] as String?;
    List<Widget> form(List<Map<String, dynamic>> circles) => [
            TextField(controller: _name, decoration: const InputDecoration(labelText: 'اسم العرض')),
            DropdownButton<String>(
              value: _kind,
              items: const [
                DropdownMenuItem(value: 'sale', child: Text('بيع')),
                DropdownMenuItem(value: 'booking', child: Text('حجز أو تسعيرة')),
                DropdownMenuItem(value: 'showcase', child: Text('من أعمال المطبخ')),
              ],
              onChanged: (value) => setState(() => _kind = value ?? 'sale'),
            ),
            DropdownButton<String>(
              value: _circleKey,
              items: [
                for (final circle in circles)
                  DropdownMenuItem(
                    value: circle['key'] as String?,
                    child: Text(circle['nameAr'] as String? ?? ''),
                  ),
              ],
              onChanged: (value) => setState(() {
                _circleKey = value;
                _kind = _defaultKind(value);
                if (scoped != null) _unit.text = _defaultUnit(value);
              }),
            ),
            if (_kind != 'showcase') ...[
              TextField(controller: _price, decoration: const InputDecoration(labelText: 'السعر'), keyboardType: TextInputType.number),
              TextField(controller: _unit, decoration: const InputDecoration(labelText: 'وحدة العرض')),
            ],
            TextField(controller: _ingredients, decoration: const InputDecoration(labelText: 'المكونات كما يكتبها الشيف')),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('برومو الشيف عند فتح المطبخ'),
              value: _profilePromo,
              onChanged: (value) => setState(() => _profilePromo = value),
            ),
            FilledButton(
              onPressed: _creating ? null : _save,
              child: Text(_creating ? 'جارٍ الحفظ…' : 'حفظ العرض وإضافة الوسائط'),
            ),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(scoped == null ? 'مشهد المطبخ' : multiCategoryLabel(scoped)),
        leading: widget.inMenuTab
            ? IconButton(
                icon: const Icon(Icons.menu),
                onPressed: () => Scaffold.of(context).openDrawer(),
              )
            : null,
      ),
      backgroundColor: AppColors.background,
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('الحالة: ${_workspace?['registrationStatus'] ?? ''}'),
          if (_workspace?['rejectionReason'] != null)
            Text('سبب الرفض: ${_workspace!['rejectionReason']}'),
          Text(enabled ? 'تجربة المشهد مفعّلة لهذا المطبخ' : 'التجربة غير مفعّلة. تبقى القائمة الحالية.'),
          if (!canEdit) const Text('هذا الحساب للقراءة فقط. التحرير يحتاج عضوية نشطة وصلاحية.'),
          if (category == 'home_cooking' || _buffet?['providerCategory'] == 'home_cooking') ...[
            const SizedBox(height: 12),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('أقدّم بوفيه مناسبات'),
              subtitle: Text(
                _buffet?['adminSuspended'] == true
                    ? 'الإدارة علّقت الخدمة. ${_buffet?['adminReason'] ?? ''}'
                    : (_buffet?['visible'] == true ? 'تظهر للعميل لأن الباقة المنشورة متاحة' : 'لن تظهر للعميل حتى تُنشر باقة بوفيه متاحة'),
              ),
              value: _buffet?['offersEventBuffet'] == true,
              onChanged: canEdit ? (value) => _setBuffet(value) : null,
            ),
            TextButton(
              onPressed: _buffet?['offersEventBuffet'] == true ? () => _open(RouteNames.eventOffers) : null,
              child: const Text('إدارة باقات المناسبات'),
            ),
          ],
          if (category == 'private_events') ...[
            const SizedBox(height: 12),
            TextButton(
              onPressed: () => _open(RouteNames.eventOffers),
              child: const Text('إدارة باقات الولائم والضيافة والإضافات'),
            ),
          ],
          if (category == 'popular_cooking' || category == 'grilling') ...[
            const SizedBox(height: 12),
            TextButton(
              onPressed: () => _open(RouteNames.chefBookingRequests),
              child: const Text('طلبات الحجز'),
            ),
          ],
          if (scoped == 'popular_cooking')
            TextButton(onPressed: () => _open(RouteNames.sideOrders), child: const Text('الطلبات الجانبية')),
          const SizedBox(height: 12),
          if (widget.startAdding && enabled && canEdit) ...[...form(circles), const Divider()],
          const Text('الدوائر'),
          for (var i = 0; i < circles.length; i++)
            ListTile(
              title: Text(circles[i]['nameAr'] as String? ?? ''),
              subtitle: Text(circles[i]['published'] == true ? 'ظاهرة للعميل' : 'مخفية عن العميل'),
              trailing: enabled
                  ? Wrap(
                      children: [
                        IconButton(onPressed: () => _moveCircle(i, -1), icon: const Icon(Icons.arrow_upward)),
                        IconButton(onPressed: () => _moveCircle(i, 1), icon: const Icon(Icons.arrow_downward)),
                        if (canEdit)
                          TextButton(
                            onPressed: () => _toggleCircle(circles[i]),
                            child: Text(circles[i]['published'] == true ? 'إخفاء' : 'إظهار'),
                          ),
                      ],
                    )
                  : null,
            ),
          if (!widget.startAdding && enabled && canEdit) ...form(circles),
          const Divider(),
          const Text('العروض المحفوظة'),
          for (var i = 0; i < offers.length; i++)
            ListTile(
              title: Text(offers[i]['name'] as String? ?? ''),
              subtitle: Text('${offers[i]['offerKind'] ?? 'قديم'} · ${offers[i]['circleKey'] ?? 'بلا فئة'} · ${offers[i]['saleUnit'] ?? 'بلا وحدة'} · ${offers[i]['isAvailable'] == true ? 'متاح' : 'موقوف'}${offers[i]['profilePromo'] == true ? ' · برومو' : ''} · ${offerPhotoUrls(offers[i]).length}/$maxOfferPhotos صور'),
              trailing: enabled && canEdit
                  ? Wrap(
                      children: [
                        IconButton(onPressed: () => _moveOffer(i, -1, eventOffer: false), icon: const Icon(Icons.arrow_upward)),
                        IconButton(onPressed: () => _moveOffer(i, 1, eventOffer: false), icon: const Icon(Icons.arrow_downward)),
                        TextButton(
                          onPressed: () => _attachMedia(offers[i]),
                          child: const Text('الوسائط'),
                        ),
                        TextButton(
                          onPressed: () => _toggleAvailability(offers[i]),
                          child: Text(offers[i]['isAvailable'] == true ? 'إيقاف' : 'إتاحة'),
                        ),
                      ],
                    )
                  : null,
            ),
          if (eventOffers.isNotEmpty) ...[
            const Divider(),
            const Text('باقات المناسبات'),
            for (var i = 0; i < eventOffers.length; i++)
              ListTile(
                title: Text(eventOffers[i]['title'] as String? ?? eventOffers[i]['id'] as String? ?? ''),
                subtitle: Text('${eventOffers[i]['circleKey'] ?? ''} · ${eventOffers[i]['saleUnit'] ?? ''} · ${eventOffers[i]['isActive'] == true ? 'نشطة' : 'موقوفة'} · ${eventOffers[i]['published'] == true ? 'ظاهرة للعميل' : 'غير ظاهرة للعميل'}'),
                trailing: enabled && canEdit
                    ? Wrap(
                        children: [
                          IconButton(onPressed: () => _moveOffer(i, -1, eventOffer: true), icon: const Icon(Icons.arrow_upward)),
                          IconButton(onPressed: () => _moveOffer(i, 1, eventOffer: true), icon: const Icon(Icons.arrow_downward)),
                          TextButton(
                            onPressed: () => _toggleEventOffer(eventOffers[i]),
                            child: Text(eventOffers[i]['isActive'] == true ? 'إيقاف' : 'نشر'),
                          ),
                        ],
                      )
                    : null,
              ),
          ],
          const Divider(),
          const Text('معاينة ما يراه العميل من الإصدار المنشور'),
          if (_preview == null)
            const Text('لا توجد معاينة عامة بعد')
          else
            for (final circle in ((_preview!['circles'] as List?) ?? []))
              ListTile(
                title: Text((circle as Map)['nameAr'] as String? ?? ''),
                subtitle: Text(
                  (((circle['offers'] as List?) ?? [])
                          .map((offer) => '${(offer as Map)['name']} · ${offer['priceHalalas'] == null ? 'بلا سعر' : Formatters.currency((offer['priceHalalas'] as num) / 100)} · ${offer['saleUnit'] ?? ''} · ${offer['actionLabel'] ?? ''}')
                          .join('، ')),
                ),
              ),
        ],
      ),
    );
  }
}
