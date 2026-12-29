import 'package:flutter/material.dart';

import 'package:vendor_app/core/utils/formatters.dart';

const sceneKinds = {
  'sale': 'صنف للطلب',
  'booking': 'خدمة للحجز',
  'showcase': 'من أعمال المطبخ',
};

String defaultSceneKind(String key) {
  if (key == 'works') return 'showcase';
  if (const {'services', 'packages', 'cooking_options', 'buffets', 'hospitality', 'event_extras'}.contains(key)) {
    return 'booking';
  }
  return 'sale';
}

class SceneOfferForm extends StatefulWidget {
  const SceneOfferForm({
    super.key, required this.circle, required this.circles, required this.save,
    this.offer, this.promo = false, this.usesEventPackages = false,
  });

  final String circle;
  final List<Map<String, dynamic>> circles;
  final Map<String, dynamic>? offer;
  final bool promo;
  final bool usesEventPackages;
  final Future<Map<String, dynamic>> Function(Map<String, dynamic>) save;

  @override
  State<SceneOfferForm> createState() => _SceneOfferFormState();
}

class _SceneOfferFormState extends State<SceneOfferForm> {
  final _key = GlobalKey<FormState>();
  late String _circle;
  late String _kind;
  late final TextEditingController _name, _price, _unit, _details, _ingredients;
  bool _saving = false;
  String? _error;

  String _initialKind(String circle) => widget.usesEventPackages && circle != 'works' ? 'sale' : defaultSceneKind(circle);

  @override
  void initState() {
    super.initState();
    final old = widget.offer;
    _circle = widget.circle;
    final storedKind = old?['offerKind'];
    _kind = widget.promo ? 'showcase' : sceneKinds.containsKey(storedKind) ? storedKind as String : _initialKind(_circle);
    _name = TextEditingController(text: old?['name'] as String?);
    final price = old?['priceHalalas'] as num?;
    _price = TextEditingController(text: price == null ? '' : (price / 100).toStringAsFixed(2));
    _unit = TextEditingController(text: old?['saleUnit'] as String? ?? (_kind == 'sale' ? 'حصة' : ''));
    _details = TextEditingController(text: old?['description'] as String?);
    _ingredients = TextEditingController(text: old?['ingredients'] as String?);
  }

  @override
  void dispose() {
    for (final controller in [_name, _price, _unit, _details, _ingredients]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (_saving || !_key.currentState!.validate()) return;
    setState(() { _saving = true; _error = null; });
    try {
      final saved = await widget.save({
        if (widget.offer != null) 'id': widget.offer!['id'],
        'name': _name.text.trim(), 'circleKey': _circle, 'offerKind': _kind,
        'profilePromo': widget.promo,
        'description': _details.text.trim(), 'ingredients': _ingredients.text.trim(),
        'price': _kind == 'showcase' ? null : Formatters.parseNumber(_price.text),
        'saleUnit': _kind == 'showcase' ? null : _unit.text.trim(),
        'isAvailable': widget.offer?['isAvailable'] != false,
      });
      if (mounted) Navigator.pop(context, saved);
    } catch (error) {
      if (mounted) setState(() { _saving = false; _error = error is FormatException ? error.message : 'تعذّر حفظ العرض. أعد المحاولة.'; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final old = widget.offer != null;
    return PopScope(
      canPop: !_saving,
      child: Scaffold(
        appBar: AppBar(title: Text(widget.promo ? 'برومو المطبخ' : old ? 'تعديل العرض' : 'إضافة عرض')),
        body: SafeArea(child: Form(key: _key, child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(controller: _name, enabled: !_saving, decoration: InputDecoration(labelText: widget.promo ? 'عنوان البرومو' : 'اسم الصنف أو الخدمة'),
              validator: (s) => (s ?? '').trim().isEmpty ? 'أدخل الاسم' : null),
            const SizedBox(height: 12),
            if (widget.promo)
              const Text('يظهر هذا المحتوى غلافًا عند فتح المطبخ. أضف صورته أو مقطعه بعد الحفظ.')
            else ...[
              DropdownButtonFormField<String>(
                value: _circle, isExpanded: true, decoration: const InputDecoration(labelText: 'الدائرة'),
                items: [for (final c in widget.circles) DropdownMenuItem(value: c['key'] as String, child: Text(c['nameAr'] as String))],
                onChanged: _saving ? null : (v) {
                  if (v != null) setState(() { _circle = v; _kind = _initialKind(v); });
                },
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                value: _kind, isExpanded: true, decoration: const InputDecoration(labelText: 'طريقة تعامل العميل'),
                items: [for (final entry in sceneKinds.entries)
                  if ((_circle != 'works' || entry.key == 'showcase' || _kind == entry.key) &&
                      (!widget.usesEventPackages || entry.key != 'booking' || _kind == entry.key))
                    DropdownMenuItem(value: entry.key, child: Text(entry.value))],
                onChanged: _saving || _circle == 'works' ? null : (v) {
                  if (v != null) setState(() => _kind = v);
                },
              ),
            ],
            if (_kind != 'showcase') ...[
              const SizedBox(height: 12),
              TextFormField(controller: _price, enabled: !_saving, decoration: InputDecoration(labelText: _kind == 'sale' ? 'السعر بالريال' : 'السعر بالريال (اختياري)'),
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                validator: (s) {
                  final raw = (s ?? '').trim();
                  if (raw.isEmpty && _kind == 'booking') return null;
                  final value = Formatters.parseNumber(raw);
                  return value == null || !value.isFinite || value < 0 ? 'أدخل سعرًا صالحًا' : null;
                }),
              const SizedBox(height: 12),
              TextFormField(controller: _unit, enabled: !_saving, decoration: const InputDecoration(labelText: 'وحدة التسعير', hintText: 'حصة، شخص، باقة…'),
                validator: (s) => (s ?? '').trim().isEmpty ? 'حدّد وحدة العرض' : null),
            ],
            const SizedBox(height: 12),
            TextFormField(controller: _details, enabled: !_saving, maxLines: 2, decoration: const InputDecoration(labelText: 'الوصف')),
            if (!widget.promo) ...[
              const SizedBox(height: 12),
              TextFormField(controller: _ingredients, enabled: !_saving, maxLines: 2, decoration: const InputDecoration(labelText: 'المكونات أو ما يشمله العرض')),
            ],
            if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
            const SizedBox(height: 16),
            FilledButton.icon(onPressed: _saving ? null : _submit, icon: const Icon(Icons.check),
              label: Text(_saving ? 'جارٍ الحفظ…' : old ? 'حفظ التعديلات' : 'حفظ وإضافة الوسائط')),
          ],
        ))),
      ),
    );
  }
}
