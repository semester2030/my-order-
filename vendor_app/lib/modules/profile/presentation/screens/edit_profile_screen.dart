import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/core/utils/formatters.dart';
import 'package:vendor_app/core/utils/validators.dart';
import 'package:vendor_app/core/widgets/app_text_field.dart';
import 'package:vendor_app/core/widgets/primary_button.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/modules/profile/domain/entities/vendor_profile.dart';
import 'package:vendor_app/modules/profile/presentation/providers/profile_state.dart';

/// شاشة تعديل البروفايل — ثيم موحد (Phase 6).
class EditProfileScreen extends ConsumerStatefulWidget {
  const EditProfileScreen({super.key});

  @override
  ConsumerState<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends ConsumerState<EditProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _tradeNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _phoneController = TextEditingController();
  final _descriptionController = TextEditingController();
  final _addressController = TextEditingController();
  final _cityController = TextEditingController();

  String? _profileId;
  String? _providerCategory;
  String? _originalAddOns;
  bool _addOnsTouched = false;
  final List<TextEditingController> _addOnNameControllers = [];
  final List<TextEditingController> _addOnPriceControllers = [];

  List<Map<String, dynamic>> _parseAddOns(String? raw) {
    if (raw == null || raw.trim().isEmpty) return [];
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      return decoded
          .whereType<Map>()
          .map((row) => {
                'name': (row['name'] ?? '').toString(),
                'price': row['price'] is num ? row['price'] : num.tryParse('${row['price']}') ?? 0,
              })
          .where((row) => (row['name'] as String).trim().isNotEmpty)
          .toList();
    } catch (_) {
      return [];
    }
  }

  void _replaceAddOnRows(List<Map<String, dynamic>> rows) {
    for (final controller in _addOnNameControllers) {
      controller.dispose();
    }
    for (final controller in _addOnPriceControllers) {
      controller.dispose();
    }
    _addOnNameControllers
      ..clear()
      ..addAll(rows.map((row) => TextEditingController(text: '${row['name']}')));
    _addOnPriceControllers
      ..clear()
      ..addAll(rows.map((row) => TextEditingController(text: '${row['price']}')));
  }

  String? _addOnPriceError() {
    for (var i = 0; i < _addOnNameControllers.length; i += 1) {
      final name = _addOnNameControllers[i].text.trim();
      if (name.isEmpty) continue;
      final price = Formatters.parseNumber(_addOnPriceControllers[i].text);
      if (price == null || price < 0) {
        return 'أدخل سعراً صالحاً للإضافة حتى لا يُحفظ صفرًا بالخطأ';
      }
    }
    return null;
  }

  String? _encodeAddOns() {
    final rows = <Map<String, dynamic>>[];
    for (var i = 0; i < _addOnNameControllers.length; i += 1) {
      final name = _addOnNameControllers[i].text.trim();
      if (name.isEmpty) continue;
      rows.add({
        'name': name,
        'price': Formatters.parseNumber(_addOnPriceControllers[i].text),
      });
    }
    return jsonEncode(rows);
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _prepareProfile());
  }

  Future<void> _prepareProfile() async {
    final state = ref.read(profileNotifierProvider);
    if (state is! ProfileLoaded) {
      await ref.read(profileNotifierProvider.notifier).loadProfile();
    }
    _fillFromProfile();
  }

  void _fillFromProfile() {
    final state = ref.read(profileNotifierProvider);
    if (state is ProfileLoaded) {
      _profileId = state.profile.id;
      _nameController.text = state.profile.name;
      _tradeNameController.text = state.profile.tradeName ?? '';
      _emailController.text = state.profile.email ?? '';
      _phoneController.text = state.profile.phoneNumber ?? '';
      _descriptionController.text = state.profile.description ?? '';
      _addressController.text = state.profile.address ?? '';
      _cityController.text = state.profile.city ?? '';
      _providerCategory = state.profile.providerCategory;
      _originalAddOns = state.profile.popularCookingAddOns;
      _addOnsTouched = false;
      _replaceAddOnRows(_parseAddOns(state.profile.popularCookingAddOns));
      if (mounted) setState(() {});
    }
  }

  void _markAddOnsTouched() {
    if (!_addOnsTouched) {
      setState(() => _addOnsTouched = true);
    }
  }

  String? _addOnsForSave(VendorProfile original) {
    final popular = _providerCategory == 'popular_cooking' || original.providerCategory == 'popular_cooking';
    if (!popular) return original.popularCookingAddOns;
    if (!_addOnsTouched) return _originalAddOns;
    return _encodeAddOns();
  }

  @override
  void dispose() {
    _nameController.dispose();
    _tradeNameController.dispose();
    _emailController.dispose();
    _phoneController.dispose();
    _descriptionController.dispose();
    _addressController.dispose();
    _cityController.dispose();
    for (final controller in _addOnNameControllers) {
      controller.dispose();
    }
    for (final controller in _addOnPriceControllers) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate() || _profileId == null) return;
    final addOnError = _addOnPriceError();
    if (addOnError != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(addOnError), backgroundColor: SemanticColors.error),
      );
      return;
    }
    final current = ref.read(profileNotifierProvider);
    if (current is! ProfileLoaded) return;
    final o = current.profile;
    final profile = VendorProfile(
      id: _profileId!,
      name: _nameController.text.trim(),
      tradeName: _tradeNameController.text.trim().isEmpty ? null : _tradeNameController.text.trim(),
      email: _emailController.text.trim().isEmpty ? null : _emailController.text.trim(),
      phoneNumber: _phoneController.text.trim().isEmpty ? null : _phoneController.text.trim(),
      description: _descriptionController.text.trim().isEmpty ? null : _descriptionController.text.trim(),
      address: _addressController.text.trim().isEmpty ? null : _addressController.text.trim(),
      city: _cityController.text.trim().isEmpty ? null : _cityController.text.trim(),
      providerCategory: (o.providerCategory == null || o.providerCategory!.isEmpty)
          ? _providerCategory
          : o.providerCategory,
      popularCookingAddOns: _addOnsForSave(o),
      isActive: o.isActive,
      isAcceptingOrders: o.isAcceptingOrders,
      registrationStatus: o.registrationStatus,
      rejectionReason: o.rejectionReason,
      bankName: o.bankName,
      bankAccountNumber: o.bankAccountNumber,
      iban: o.iban,
      accountHolderName: o.accountHolderName,
      swiftCode: o.swiftCode,
    );
    final ok = await ref.read(profileNotifierProvider.notifier).updateProfile(profile);
    if (!mounted) return;
    if (ok) {
      if (mounted) context.pop();
    } else {
      final state = ref.read(profileNotifierProvider);
      if (state is ProfileSaveError && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(state.message),
            backgroundColor: SemanticColors.error,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(profileNotifierProvider);
    final saving = state is ProfileSaving;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        foregroundColor: AppColors.textPrimary,
        elevation: 0,
        title: Text(
          'تعديل البروفايل',
          style: TextStyles.headlineSmall.copyWith(color: AppColors.textPrimary),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: EdgeInsets.symmetric(horizontal: Insets.lg),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Gaps.lgV,
                AppTextField(
                  controller: _nameController,
                  validator: (v) => Validators.required(v, 'الاسم'),
                  decoration: InputDecoration(
                    labelText: 'الاسم',
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _tradeNameController,
                  decoration: InputDecoration(
                    labelText: 'الاسم التجاري',
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _emailController,
                  keyboardType: TextInputType.emailAddress,
                  validator: (v) => v != null && v.trim().isEmpty ? null : Validators.email(v),
                  decoration: InputDecoration(
                    labelText: 'البريد الإلكتروني',
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  validator: Validators.phone,
                  decoration: InputDecoration(
                    labelText: 'رقم الهاتف',
                    helperText: AppLocalizations.of(context).vendorPhoneStcReceiveHint,
                    helperMaxLines: 2,
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _descriptionController,
                  maxLines: 3,
                  decoration: InputDecoration(
                    labelText: 'الوصف',
                    alignLabelWithHint: true,
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _addressController,
                  decoration: InputDecoration(
                    labelText: 'العنوان',
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                AppTextField(
                  controller: _cityController,
                  decoration: InputDecoration(
                    labelText: 'المدينة',
                    border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                    filled: true,
                    fillColor: AppColors.surface,
                  ),
                ),
                Gaps.mdV,
                if ((_providerCategory == null || _providerCategory!.isEmpty))
                  DropdownButtonFormField<String?>(
                    value: (_providerCategory == null || _providerCategory!.isEmpty) ? null : _providerCategory,
                    decoration: InputDecoration(
                      labelText: 'نوع الخدمة',
                      border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                      filled: true,
                      fillColor: AppColors.surface,
                    ),
                    items: const [
                      DropdownMenuItem<String?>(value: null, child: Text('اختر نوع الخدمة')),
                      DropdownMenuItem<String?>(value: 'home_cooking', child: Text('الطبخ المنزلي')),
                      DropdownMenuItem<String?>(value: 'popular_cooking', child: Text('طبخ الذبائح')),
                      DropdownMenuItem<String?>(value: 'grilling', child: Text('الشواء الخارجي')),
                      DropdownMenuItem<String?>(value: 'private_events', child: Text('الولائم والمناسبات')),
                    ],
                    onChanged: (value) => setState(() => _providerCategory = value),
                  )
                else
                  Text('نوع الخدمة: $_providerCategory'),
                if (_providerCategory == 'popular_cooking') ...[
                  Gaps.mdV,
                  Text('إضافات طبخ الذبائح', style: TextStyles.titleSmall),
                  Gaps.smV,
                  for (var i = 0; i < _addOnNameControllers.length; i += 1) ...[
                    Row(
                      children: [
                        Expanded(
                          child: AppTextField(
                            controller: _addOnNameControllers[i],
                            onChanged: (_) => _markAddOnsTouched(),
                            decoration: InputDecoration(
                              labelText: 'اسم الإضافة',
                              border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                              filled: true,
                              fillColor: AppColors.surface,
                            ),
                          ),
                        ),
                        Gaps.smH,
                        SizedBox(
                          width: 96,
                          child: AppTextField(
                            controller: _addOnPriceControllers[i],
                            keyboardType: TextInputType.number,
                            onChanged: (_) => _markAddOnsTouched(),
                            decoration: InputDecoration(
                              labelText: 'السعر',
                              border: OutlineInputBorder(borderRadius: AppRadius.mdAll),
                              filled: true,
                              fillColor: AppColors.surface,
                            ),
                          ),
                        ),
                        IconButton(
                          onPressed: () => setState(() {
                            _addOnsTouched = true;
                            _addOnNameControllers.removeAt(i).dispose();
                            _addOnPriceControllers.removeAt(i).dispose();
                          }),
                          icon: const Icon(Icons.delete_outline),
                        ),
                      ],
                    ),
                    Gaps.smV,
                  ],
                  TextButton.icon(
                    onPressed: () => setState(() {
                      _addOnNameControllers.add(TextEditingController());
                      _addOnPriceControllers.add(TextEditingController());
                    }),
                    icon: const Icon(Icons.add),
                    label: const Text('إضافة صف'),
                  ),
                ],
                Gaps.xlV,
                PrimaryButton(
                  label: saving ? 'جاري الحفظ...' : 'حفظ',
                  onPressed: saving ? null : _save,
                ),
                Gaps.xxlV,
              ],
            ),
          ),
        ),
      ),
    );
  }
}
