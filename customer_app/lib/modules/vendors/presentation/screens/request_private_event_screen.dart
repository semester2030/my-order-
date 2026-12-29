// ignore_for_file: prefer_const_constructors

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/theme/design_system.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/widgets/primary_button.dart';
import '../../../../core/widgets/app_text_field.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../addresses/domain/entities/address.dart';
import '../../../addresses/presentation/providers/address_notifier.dart';
import '../providers/vendor_notifier.dart';
import '../../domain/repositories/vendors_repo.dart';
import '../../../../core/di/providers.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/storage/storage_keys.dart';
import '../../booking_attempt.dart';
import '../../booking_recovery.dart';
import '../../price_consent.dart';
import '../../../../core/errors/network_exceptions.dart';

/// ثوابت أنواع المناسبات والخدمات
const List<(String, String)> kEventTypes = [
  ('wedding', 'eventTypeWedding'),
  ('graduation', 'eventTypeGraduation'),
  ('henna', 'eventTypeHenna'),
  ('engagement', 'eventTypeEngagement'),
  ('other', 'eventTypeOther'),
];
const List<(String, String)> kServiceTypes = [
  ('buffet', 'serviceBuffet'),
  ('desserts', 'serviceDesserts'),
  ('drinks', 'serviceDrinks'),
  ('staff', 'serviceStaff'),
];

class RequestPrivateEventScreen extends ConsumerStatefulWidget {
  final String vendorId;
  final String? offerId;

  const RequestPrivateEventScreen({super.key, required this.vendorId, this.offerId});

  @override
  ConsumerState<RequestPrivateEventScreen> createState() =>
      _RequestPrivateEventScreenState();
}

class _RequestPrivateEventScreenState
    extends ConsumerState<RequestPrivateEventScreen> {
  final _notesController = TextEditingController();
  String? _eventType;
  DateTime? _selectedDate;
  TimeOfDay? _selectedTime;
  String? _selectedAddressId;
  bool _isSubmitting = false;
  final Map<String, int> _serviceGuests = {};
  Map<String, dynamic>? _selectedPackage;
  String? _idempotencyKey;
  num? _serverQuotedAmount;
  String? _serverUnit;
  String? _serverPriceMode;
  int? _reviewedGuests;
  bool _awaitingReconfirm = false;
  bool _quoteFailed = false;
  bool _quoteSeen = false;
  bool _attemptSent = false;
  String? _quoteError;
  String? _conflictMessage;
  final PriceConsentGate _consent = PriceConsentGate();

  @override
  void initState() {
    super.initState();
    _restoreAttempt().then((_) => _recoverSentAttempt()).then((recovered) {
      if (!recovered) _loadPackage();
    });
  }

  bool get _hasDraftLookup => _idempotencyKey != null;

  String get _attemptIntent => 'private-${widget.vendorId}-${widget.offerId ?? 'open'}';

  Future<void> _restoreAttempt() async {
    final storage = ref.read(localStorageProvider);
    final accountId = await storage.getString(StorageKeys.userId) ?? 'signed-out';
    final attempt = BookingAttempt(storage);
    final key = await attempt.keyFor(accountId: accountId, intent: _attemptIntent);
    final draft = await attempt.readDraft(accountId: accountId, intent: _attemptIntent);
    if (!mounted) return;
    setState(() {
      _idempotencyKey = key;
      if (draft == null) return;
      _attemptSent = draft['sent'] == true;
      _eventType = draft['eventType']?.toString() ?? _eventType;
      final date = draft['eventDate']?.toString();
      if (date != null && date.length >= 10) _selectedDate = DateTime.tryParse(date.substring(0, 10));
      final time = draft['eventTime']?.toString();
      if (time != null && time.length >= 5) {
        final parts = time.split(':');
        _selectedTime = TimeOfDay(hour: int.parse(parts[0]), minute: int.parse(parts[1]));
      }
      _selectedAddressId = draft['addressId']?.toString() ?? _selectedAddressId;
      final notes = draft['notes']?.toString();
      if (notes != null) _notesController.text = notes;
      final guests = draft['serviceGuests'];
      if (guests is Map) {
        _serviceGuests
          ..clear()
          ..addAll(guests.map((key, value) => MapEntry(key.toString(), (value as num).toInt())));
      }
    });
  }

  Future<bool> _recoverSentAttempt() async {
    if (_idempotencyKey == null) return false;
    final storage = ref.read(localStorageProvider);
    final accountId = await storage.getString(StorageKeys.userId) ?? 'signed-out';
    final draft = await BookingAttempt(storage).readDraft(accountId: accountId, intent: _attemptIntent);
    // مسودة الجولة الأولى قد تحمل مفتاحًا بلا sent وتكون قد أُرسلت.
    if (draft == null) return false;
    try {
      final recovered = await ref.read(apiClientProvider).get('/private-event-requests/attempt/$_idempotencyKey');
      final data = recovered.data;
      if (data is! Map || !privateBookingMatchesDraft(Map<String, dynamic>.from(data), draft)) {
        if (mounted) setState(() => _conflictMessage = 'الحجز المسترجع لا يطابق المسودة الحالية');
        return true;
      }
      await BookingAttempt(storage).clear(accountId: accountId, intent: _attemptIntent);
      if (!mounted) return true;
      final id = data['id'] as String?;
      if (id != null) {
        context.go('${RouteNames.myPrivateEventRequests}/$id');
      } else {
        context.go(RouteNames.myPrivateEventRequests);
      }
      return true;
    } catch (error) {
      if (isConfirmedMissingAttempt(error)) return false;
      if (mounted) {
        setState(() {
          _quoteError = isMissingRecoveryRoute(error)
              ? 'مسار استعادة الحجز غير متاح على هذا الخادم. المسودة محفوظة ولن يُنشأ حجز جديد'
              : 'تعذّر التحقق من الحجز السابق. أعد المحاولة دون إنشاء حجز جديد';
        });
      }
      return true;
    }
  }

  Future<void> _startNewBooking() async {
    final storage = ref.read(localStorageProvider);
    final accountId = await storage.getString(StorageKeys.userId) ?? 'signed-out';
    await BookingAttempt(storage).clear(accountId: accountId, intent: _attemptIntent);
    if (!mounted) return;
    setState(() {
      _conflictMessage = null;
      _idempotencyKey = null;
      _awaitingReconfirm = false;
    });
    await _restoreAttempt();
  }

  Future<void> _loadPackage() async {
    if (widget.offerId == null || widget.offerId!.isEmpty) {
      await _refreshServerQuote();
      return;
    }
    try {
      final response = await ref
          .read(apiClientProvider)
          .get('/kitchen-experience/vendors/${widget.vendorId}');
      final data = response.data;
      if (data is Map) {
        final circles = data['circles'];
        if (circles is List) {
          for (final circle in circles) {
            final offers = circle is Map ? circle['offers'] : null;
            if (offers is! List) continue;
            for (final offer in offers) {
              if (offer is Map && offer['id'] == widget.offerId) {
                if (mounted) {
                  setState(() {
                    _selectedPackage = Map<String, dynamic>.from(offer);
                    final serviceType = (offer['serviceType'] as String?)?.trim();
                    final selectedType = (serviceType != null && serviceType.isNotEmpty) ? serviceType : 'buffet';
                    final minGuests = offer['minGuests'];
                    if (minGuests is num && (_serviceGuests[selectedType] ?? 0) < minGuests.toInt()) {
                      _serviceGuests[selectedType] = minGuests.toInt();
                    } else {
                      _serviceGuests.putIfAbsent(selectedType, () => 8);
                    }
                  });
                }
                break;
              }
            }
          }
        }
      }
    } catch (_) {
      // تعذّر المشهد لا يمنع معاينة السعر إن نجح جواب الخادم.
    }
    if (_serviceGuests.isEmpty) {
      if (mounted) setState(() => _serviceGuests.putIfAbsent('buffet', () => 8));
    }
    await _refreshServerQuote();
  }

  bool _quoteChanged({
    required num? amount,
    required String? unit,
    required String? mode,
    required int guests,
  }) {
    if (_reviewedGuests == null && _serverPriceMode == null && _serverQuotedAmount == null) {
      return false;
    }
    return _serverQuotedAmount != amount ||
        _serverUnit != unit ||
        _serverPriceMode != mode ||
        _reviewedGuests != guests;
  }

  Future<bool> _refreshServerQuote({bool markReviewed = true}) async {
    final token = _consent.beginPreview();
    final guests = _totalGuests < 1 ? 1 : _totalGuests;
    final vendorId = widget.vendorId;
    final offerId = widget.offerId;
    if (offerId == null || offerId.isEmpty) {
      if (!_consent.accepts(token) || !mounted) return false;
      setState(() {
        _serverPriceMode = 'quote';
        _serverQuotedAmount = null;
        _serverUnit = null;
        _reviewedGuests = guests;
        _quoteFailed = false;
        _quoteError = null;
        _quoteSeen = true;
        _consent.markSeen();
      });
      return true;
    }
    try {
      final response = await ref.read(apiClientProvider).get(
        '/private-event-requests/quote',
        queryParameters: {
          'vendorId': vendorId,
          'offerId': offerId,
          'guestsCount': guests,
        },
      );
      if (!_consent.accepts(token) || vendorId != widget.vendorId || offerId != widget.offerId || guests != (_totalGuests < 1 ? 1 : _totalGuests)) {
        return false;
      }
      final data = response.data;
      if (data is! Map) throw NetworkException.serverError(message: 'تعذّرت معاينة السعر');
      if (!mounted) return false;
      final amount = data['quotedAmount'];
      final nextAmount = amount is num ? amount : null;
      final nextUnit = data['offerUnit'] as String?;
      final nextMode = data['priceMode'] as String?;
      final changed = _quoteChanged(amount: nextAmount, unit: nextUnit, mode: nextMode, guests: guests);
      setState(() {
        _serverQuotedAmount = nextAmount;
        _serverUnit = nextUnit;
        _serverPriceMode = nextMode;
        _quoteFailed = false;
        _quoteError = null;
        if (markReviewed || changed) {
          _reviewedGuests = guests;
        }
        if (changed) {
          _awaitingReconfirm = true;
          _consent.invalidate();
        }
        _quoteSeen = true;
        _consent.markSeen();
      });
      return !changed;
    } catch (error) {
      if (!_consent.accepts(token) || !mounted) return false;
      setState(() {
        _quoteFailed = true;
        _quoteSeen = false;
        _consent.invalidate();
        _quoteError = 'تعذّرت معاينة السعر. لن يُرسل الحجز قبل مراجعة الشروط الحالية';
      });
      return false;
    }
  }

  @override
  void dispose() {
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: now.add(const Duration(days: 1)),
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (picked != null) {
      setState(() {
        _selectedDate = picked;
        _awaitingReconfirm = true;
        _quoteSeen = false;
        _consent.invalidate();
      });
    }
  }

  Future<void> _pickTime() async {
    final picked = await showTimePicker(
      context: context,
      initialTime: _selectedTime ?? const TimeOfDay(hour: 18, minute: 0),
    );
    if (picked != null) {
      setState(() {
        _selectedTime = picked;
        _awaitingReconfirm = true;
        _quoteSeen = false;
        _consent.invalidate();
      });
    }
  }

  void _setServiceGuests(String serviceType, int guests) {
    setState(() {
      if (guests > 0) {
        _serviceGuests[serviceType] = guests;
      } else {
        _serviceGuests.remove(serviceType);
      }
      _awaitingReconfirm = true;
      _quoteSeen = false;
      _consent.invalidate();
    });
    _refreshServerQuote();
  }

  List<PrivateEventServiceRequest> _buildServices() {
    return _serviceGuests.entries
        .map((e) => PrivateEventServiceRequest(
              serviceType: e.key,
              guestsCount: e.value,
            ))
        .toList();
  }

  int get _totalGuests =>
      _serviceGuests.values.fold(0, (a, b) => a + b);

  Future<void> _submitRequest() async {
    if (_isSubmitting) return;
    setState(() => _isSubmitting = true);
    final l = AppLocalizations.of(context);
    if (_eventType == null) {
      if (mounted) setState(() => _isSubmitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l.eventTypeLabel),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    if (_selectedDate == null || _selectedTime == null) {
      if (mounted) setState(() => _isSubmitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l.selectDateAndTime),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    if (_selectedAddressId == null || _selectedAddressId!.isEmpty) {
      if (mounted) setState(() => _isSubmitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l.selectEventAddress),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    final services = _buildServices();
    if (services.isEmpty) {
      if (mounted) setState(() => _isSubmitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l.selectAtLeastOneService),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    if (_idempotencyKey == null) await _restoreAttempt();
    if (_hasDraftLookup && await _recoverSentAttempt()) {
      if (mounted) setState(() => _isSubmitting = false);
      return;
    }

    final hadSeen = _quoteSeen;
    final previewOk = await _refreshServerQuote(markReviewed: false);
    final maySubmit = _consent.maySubmitAfterPreview(
      hadSeenBeforePress: hadSeen,
      previewOk: previewOk && !_quoteFailed,
      changed: _awaitingReconfirm,
    );
    if (!maySubmit) {
      if (!mounted) return;
      setState(() {
        _isSubmitting = false;
        if (previewOk && !_quoteFailed) _awaitingReconfirm = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            (!previewOk || _quoteFailed)
                ? (_quoteError ?? 'تعذّرت معاينة السعر. لن يُرسل الحجز قبل مراجعة الشروط الحالية')
                : 'راجع المبلغ والوحدة ونمط السعر ثم أكّد مرة أخرى',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final eventDate =
        '${_selectedDate!.year}-${_selectedDate!.month.toString().padLeft(2, '0')}-${_selectedDate!.day.toString().padLeft(2, '0')}';
    final eventTime =
        '${_selectedTime!.hour.toString().padLeft(2, '0')}:${_selectedTime!.minute.toString().padLeft(2, '0')}';
    final notes = _notesController.text.trim().isEmpty ? null : _notesController.text.trim();
    final snapshotGuests = _totalGuests;
    final snapshotAddress = _selectedAddressId;
    final snapshotType = _eventType!;
    final snapshotServices = List<PrivateEventServiceRequest>.from(services);
    final snapshotAmount = _serverQuotedAmount;
    final snapshotMode = _serverPriceMode ?? 'quote';
    final snapshotUnit = _serverUnit;
    final snapshotKey = _idempotencyKey;
    final draft = <String, dynamic>{
      'vendorId': widget.vendorId,
      'offerId': widget.offerId,
      'eventType': snapshotType,
      'eventDate': eventDate,
      'eventTime': eventTime,
      'guestsCount': snapshotGuests,
      'addressId': snapshotAddress,
      'notes': notes,
      'serviceGuests': Map<String, int>.from(_serviceGuests),
      'priceMode': snapshotMode,
      'quotedAmount': snapshotAmount,
      'offerUnit': snapshotUnit,
      'services': snapshotServices
          .map((service) => {
                'serviceType': service.serviceType,
                'guestsCount': service.guestsCount,
                if (service.notes != null) 'notes': service.notes,
              })
          .toList(),
      'offerServiceType': _selectedPackage?['serviceType'],
      'sent': true,
    };
    final storage = ref.read(localStorageProvider);
    final accountId = await storage.getString(StorageKeys.userId) ?? 'signed-out';
    await BookingAttempt(storage).saveDraft(
      accountId: accountId,
      intent: _attemptIntent,
      draft: draft,
    );
    _attemptSent = true;

    try {
      final repo = ref.read(vendorsRepositoryProvider);
      Map<String, dynamic> created;
      try {
        created = await repo.createPrivateEventRequest(
          CreatePrivateEventRequestParams(
            vendorId: widget.vendorId,
            addressId: snapshotAddress,
            eventType: snapshotType,
            eventDate: eventDate,
            eventTime: eventTime,
            guestsCount: snapshotGuests,
            services: snapshotServices,
            notes: notes,
            offerId: widget.offerId,
            idempotencyKey: snapshotKey,
            expectedQuotedAmount: snapshotAmount,
            expectedPriceMode: snapshotMode,
            expectedGuestsCount: snapshotGuests,
            expectedOfferUnit: snapshotUnit,
          ),
        );
      } catch (error) {
        if (isBookingConflict(error)) {
          final message = error is NetworkException ? error.message : 'تعارض في شروط الحجز';
          if (mounted) setState(() => _conflictMessage = message);
          if (message.contains('تغيّر') || message.contains('شروط')) {
            await _refreshServerQuote();
            if (mounted) setState(() => _awaitingReconfirm = true);
          }
          rethrow;
        }
        final key = snapshotKey;
        if (key == null || !isUnknownBookingOutcome(error)) rethrow;
        final recovered = await ref.read(apiClientProvider).get('/private-event-requests/attempt/$key');
        final data = recovered.data;
        if (data is! Map || !privateBookingMatchesDraft(Map<String, dynamic>.from(data), draft)) {
          if (mounted) {
            setState(() => _conflictMessage = 'الحجز المسترجع لا يطابق المسودة الحالية');
          }
          throw NetworkException.conflict(message: 'الحجز المسترجع لا يطابق المسودة الحالية');
        }
        created = Map<String, dynamic>.from(data);
      }
      await BookingAttempt(storage).clear(
        accountId: accountId,
        intent: _attemptIntent,
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('بانتظار رد المطبخ'),
          backgroundColor: AppColors.primary,
        ),
      );
      final id = created['id'] as String?;
      if (id != null) {
        context.go('${RouteNames.myPrivateEventRequests}/$id');
      } else {
        context.go(RouteNames.myPrivateEventRequests);
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('${l.requestFailed}: ${e.toString()}'),
          backgroundColor: AppColors.error,
        ),
      );
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  Widget _buildSectionCard({
    required IconData icon,
    required String title,
    required Widget child,
  }) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(Insets.lg),
      decoration: BoxDecoration(
        color: AppColors.surfaceElevated,
        borderRadius: AppRadius.lgAll,
        border: Border.all(color: AppColors.border, width: 1),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.04),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(Insets.sm),
                decoration: BoxDecoration(
                  color: AppColors.primaryContainer,
                  borderRadius: AppRadius.mdAll,
                ),
                child: Icon(icon, color: AppColors.primary, size: 24),
              ),
              Gaps.mdH,
              Text(title, style: TextStyles.titleMedium),
            ],
          ),
          Gaps.mdV,
          child,
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final vendorState = ref.watch(vendorNotifierProvider(widget.vendorId));

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(l.requestPrivateEvent),
        backgroundColor: Colors.transparent,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back, color: AppColors.textPrimary),
          onPressed: () => context.pop(),
        ),
      ),
      body: vendorState.when(
        initial: () =>
            const Center(child: CircularProgressIndicator(color: AppColors.primary)),
        loading: () =>
            const Center(child: CircularProgressIndicator(color: AppColors.primary)),
        error: (msg) => Center(
          child: Padding(
            padding: const EdgeInsets.all(Insets.lg),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(msg, textAlign: TextAlign.center),
                Gaps.mdV,
                FilledButton(
                  onPressed: () => ref
                      .read(vendorNotifierProvider(widget.vendorId).notifier)
                      .refresh(),
                  child: Text(l.retry),
                ),
              ],
            ),
          ),
        ),
        loaded: (vendor, _) {
          final addressState = ref.watch(addressNotifierProvider);
          return SingleChildScrollView(
            padding: const EdgeInsets.all(Insets.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  l.servicesNeeded,
                  style: TextStyles.headlineMedium,
                ),
                Gaps.smV,
                Text(
                  '${l.requestPrivateEvent} ${vendor.name}',
                  style: TextStyles.bodyMedium.copyWith(
                    color: AppColors.textSecondary,
                  ),
                ),
                if (_quoteError != null) ...[
                  Gaps.smV,
                  Text(_quoteError!, style: TextStyles.bodyMedium.copyWith(color: AppColors.error)),
                ],
                if (_selectedPackage != null) ...[
                  Gaps.smV,
                  Text('الباقة: ${_selectedPackage!['name'] ?? ''}'),
                  Text('معرّف الباقة: ${_selectedPackage!['id'] ?? widget.offerId ?? ''}'),
                  if (_selectedPackage!['description'] != null)
                    Text('الشروط: ${_selectedPackage!['description']}'),
                  if (_selectedPackage!['minGuests'] != null)
                    Text('الحد الأدنى للضيوف: ${_selectedPackage!['minGuests']}'),
                ],
                if (_quoteSeen || _serverPriceMode != null) ...[
                  Gaps.smV,
                  if (_serverUnit != null) Text('الوحدة: $_serverUnit'),
                  Text('العدد: $_totalGuests'),
                  if (_serverPriceMode == 'priced' && _serverQuotedAmount != null)
                    Text('المبلغ المعتمد من الخادم: ${Formatters.currency(_serverQuotedAmount)}')
                  else if (_serverPriceMode == 'quote')
                    const Text('طلب عرض سعر')
                  else if (_quoteFailed)
                    const Text('تعذّرت مراجعة السعر الحالي'),
                  if (_serverPriceMode == 'priced')
                    const Text('السعر معلن. قبول المطبخ يؤكد استلام الطلب ولا يسجّل دفعًا.'),
                  if (_serverPriceMode == 'quote')
                    const Text('هذه الباقة تتطلب عرض سعر بعد استلام المطبخ للطلب.'),
                ],
                Gaps.xlV,
                _buildSectionCard(
                  icon: Icons.brunch_dining_rounded,
                  title: l.eventTypeLabel,
                  child: Wrap(
                    spacing: Insets.sm,
                    runSpacing: Insets.sm,
                    children: kEventTypes.map((e) {
                      final (value, key) = e;
                      final label = key == 'eventTypeWedding'
                          ? l.eventTypeWedding
                          : key == 'eventTypeGraduation'
                              ? l.eventTypeGraduation
                              : key == 'eventTypeHenna'
                                  ? l.eventTypeHenna
                                  : key == 'eventTypeEngagement'
                                      ? l.eventTypeEngagement
                                      : l.eventTypeOther;
                      final isSelected = _eventType == value;
                      return FilterChip(
                        label: Text(label),
                        selected: isSelected,
                        onSelected: (_) => setState(() {
                          _eventType = value;
                          _awaitingReconfirm = true;
                          _quoteSeen = false;
                          _consent.invalidate();
                        }),
                        selectedColor: AppColors.primaryContainer,
                        checkmarkColor: AppColors.primary,
                      );
                    }).toList(),
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.restaurant,
                  title: l.servicesNeeded,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: kServiceTypes.map((e) {
                      final (value, key) = e;
                      final label = key == 'serviceBuffet'
                          ? l.serviceBuffet
                          : key == 'serviceDesserts'
                              ? l.serviceDesserts
                              : key == 'serviceDrinks'
                                  ? l.serviceDrinks
                                  : l.serviceStaff;
                      final guests = _serviceGuests[value] ?? 0;
                      return Padding(
                        padding: const EdgeInsets.only(bottom: Insets.md),
                        child: Row(
                          children: [
                            Expanded(
                              flex: 2,
                              child: Text(label, style: TextStyles.bodyMedium),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  onPressed: guests > 0
                                      ? () => _setServiceGuests(
                                          value, guests - 1)
                                      : null,
                                  icon: const Icon(Icons.remove_circle_outline),
                                ),
                                SizedBox(
                                  width: 40,
                                  child: Text(
                                    '$guests',
                                    textAlign: TextAlign.center,
                                    style: TextStyles.titleMedium,
                                  ),
                                ),
                                IconButton(
                                  onPressed: () =>
                                      _setServiceGuests(value, guests + 1),
                                  icon: const Icon(Icons.add_circle_outline),
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.people,
                  title: l.guestsCount,
                  child: Text(
                    '$_totalGuests ${l.guestsCount}',
                    style: TextStyles.titleMedium,
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.calendar_today,
                  title: l.date,
                  child: InkWell(
                    onTap: _pickDate,
                    borderRadius: AppRadius.mdAll,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: Insets.sm),
                      child: Row(
                        children: [
                          Icon(Icons.calendar_month,
                              color: AppColors.primary, size: 28),
                          Gaps.mdH,
                          Expanded(
                            child: Text(
                              _selectedDate != null
                                  ? '${_selectedDate!.year}-${_selectedDate!.month.toString().padLeft(2, '0')}-${_selectedDate!.day.toString().padLeft(2, '0')}'
                                  : l.selectDate,
                              style: TextStyles.bodyLarge.copyWith(
                                color: _selectedDate != null
                                    ? AppColors.textPrimary
                                    : AppColors.textSecondary,
                              ),
                            ),
                          ),
                          Icon(Icons.chevron_left,
                              color: AppColors.textTertiary),
                        ],
                      ),
                    ),
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.access_time,
                  title: l.startTime,
                  child: InkWell(
                    onTap: _pickTime,
                    borderRadius: AppRadius.mdAll,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: Insets.sm),
                      child: Row(
                        children: [
                          Icon(Icons.schedule,
                              color: AppColors.primary, size: 28),
                          Gaps.mdH,
                          Expanded(
                            child: Text(
                              _selectedTime != null
                                  ? _selectedTime!.format(context)
                                  : l.selectTime,
                              style: TextStyles.bodyLarge.copyWith(
                                color: _selectedTime != null
                                    ? AppColors.textPrimary
                                    : AppColors.textSecondary,
                              ),
                            ),
                          ),
                          Icon(Icons.chevron_left,
                              color: AppColors.textTertiary),
                        ],
                      ),
                    ),
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.location_on,
                  title: l.selectEventAddress,
                  child: addressState.when(
                    initial: () => const Center(
                        child: CircularProgressIndicator(color: AppColors.primary)),
                    loading: () => const Center(
                        child: CircularProgressIndicator(color: AppColors.primary)),
                    error: (msg) => Text(msg,
                        style: TextStyles.bodySmall.copyWith(
                            color: AppColors.error)),
                    loaded: (List<Address> addresses) {
                      if (addresses.isEmpty) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              l.noAddressAddOne,
                              style: TextStyles.bodyMedium.copyWith(
                                  color: AppColors.textSecondary),
                            ),
                            Gaps.smV,
                            FilledButton.icon(
                              onPressed: () =>
                                  context.push(RouteNames.addAddress),
                              icon: const Icon(Icons.add_location_alt),
                              label: Text(l.addAddress),
                            ),
                          ],
                        );
                      }
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: addresses.map((addr) {
                          final label = addr.label.isNotEmpty
                              ? addr.label
                              : addr.streetAddress;
                          return RadioListTile<String>(
                            value: addr.id,
                            groupValue: _selectedAddressId,
                            onChanged: (v) => setState(() {
                              _selectedAddressId = v;
                              _awaitingReconfirm = true;
                              _quoteSeen = false;
                              _consent.invalidate();
                            }),
                            title: Text(label, style: TextStyles.bodyMedium),
                            subtitle: Text(
                              '${addr.streetAddress}${addr.building != null ? '، مبنى ${addr.building}' : ''}',
                              style: TextStyles.bodySmall.copyWith(
                                  color: AppColors.textSecondary),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          );
                        }).toList(),
                      );
                    },
                  ),
                ),
                Gaps.lgV,
                _buildSectionCard(
                  icon: Icons.note_alt_outlined,
                  title: l.additionalNotes,
                  child: AppTextField(
                    controller: _notesController,
                    hint: l.notesHintHome,
                    maxLines: 2,
                  ),
                ),
                if (_conflictMessage != null) ...[
                  Gaps.lgV,
                  Text(
                    _conflictMessage!,
                    style: TextStyles.bodyMedium.copyWith(color: AppColors.error),
                  ),
                  TextButton(
                    onPressed: _isSubmitting ? null : _startNewBooking,
                    child: const Text('بدء حجز جديد'),
                  ),
                ],
                Gaps.lgV,
                if (_quoteSeen) ...[
                  Text(
                    _serverPriceMode == 'quote'
                        ? 'طلب عرض سعر · العدد $_totalGuests'
                        : 'المبلغ: ${Formatters.currency(_serverQuotedAmount)} · ${_serverUnit ?? ''} · العدد $_totalGuests',
                    style: TextStyles.titleSmall,
                  ),
                  Gaps.smV,
                ],
                Gaps.xxlV,
                PrimaryButton(
                  onPressed: _isSubmitting ? null : _submitRequest,
                  isLoading: _isSubmitting,
                  text: l.sendRequest,
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
