// ignore_for_file: prefer_const_constructors

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/errors/network_exceptions.dart';
import '../../../../core/config/app_features.dart';
import '../../../../core/config/service_request_ui.dart';
import '../../../../core/di/providers.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/design_system.dart';
import '../../../../core/utils/vendor_contact_helpers.dart';
import '../../../../core/widgets/event_request_progress_timeline.dart';
import '../../../../core/widgets/stc_bank_mobile_transfer_panel.dart';
import '../providers/my_home_cooking_notifier.dart';

/// تفاصيل طلب طبخ منزلي + إعلان التحويل بعد عرض السعر.
class HomeCookingRequestDetailScreen extends ConsumerStatefulWidget {
  const HomeCookingRequestDetailScreen({super.key, required this.requestId});

  final String requestId;

  @override
  ConsumerState<HomeCookingRequestDetailScreen> createState() =>
      _HomeCookingRequestDetailScreenState();
}

class _HomeCookingRequestDetailScreenState extends ConsumerState<HomeCookingRequestDetailScreen> {
  Map<String, dynamic>? _row;
  String? _loadError;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      try {
        final features = await ref.read(apiClientProvider).get('/platform-features');
        final data = features.data;
        if (data is Map) {
          AppFeatures.applyServerFlags(
            stcEnabled: data['stcBankMobileTransferEnabled'] == true,
            serviceEnabled: data['servicePaymentEnabled'] != false,
          );
        }
      } catch (_) {}
      final repo = ref.read(vendorsRepositoryProvider);
      final row = await repo.getMyHomeCookingRequestById(widget.requestId);
      if (!mounted) return;
      setState(() {
        _row = row;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loadError = 'err';
        _loading = false;
      });
    }
  }

  String? _stringField(Map<String, dynamic> row, String camel, String snake) {
    final v = row[camel] ?? row[snake];
    if (v == null) return null;
    return v.toString();
  }

  String _vendorName(Map<String, dynamic> row) {
    final v = row['vendor'];
    if (v is Map<String, dynamic>) {
      final n = v['name'] ?? v['trade_name'] ?? v['tradeName'];
      if (n is String && n.isNotEmpty) return n;
    }
    return '—';
  }

  String _statusLabel(AppLocalizations l10n, String? status) {
    switch (status) {
      case 'quoted':
        return quotedServiceStatusLabel(l10n);
      case 'payment_pending':
        return l10n.homeCookingStatusPaymentPending;
      case 'accepted':
        return l10n.homeCookingStatusAccepted;
      case 'ready':
        return l10n.homeCookingStatusReadyShort;
      case 'handed_over':
        return l10n.homeCookingStatusHandedOver;
      case 'completed':
        return l10n.homeCookingStatusCompleted;
      case 'rejected':
        return l10n.homeCookingStatusRejected;
      case 'cancelled':
        return l10n.homeCookingStatusCancelled;
      case 'pending':
      default:
        return l10n.homeCookingStatusPending;
    }
  }

  Future<void> _showConfirmReceiptDialog(String id) async {
    final l10n = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.homeCookingConfirmReceiptTitle),
        content: SingleChildScrollView(
          child: Text(l10n.homeCookingConfirmReceiptMessage, style: TextStyles.bodyMedium),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.homeCookingConfirmReceiptButton)),
        ],
      ),
    );
    if (go != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(vendorsRepositoryProvider).confirmHomeCookingReceipt(id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.homeCookingReceiptConfirmedSnackbar)),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool _canCancel(String? status) {
    return status == 'pending' || status == 'quoted' || status == 'payment_pending';
  }

  Future<void> _confirmCancel(String id) async {
    final l10n = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.chefBookingCancelTitle),
        content: Text(l10n.chefBookingCancelMessage),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.chefBookingConfirmCancel)),
        ],
      ),
    );
    if (go != true || !mounted) return;

    final ok = await ref.read(myHomeCookingNotifierProvider.notifier).cancelRequest(id);
    if (!mounted) return;
    if (ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.chefBookingCancelledSnackbar)),
      );
      await _load();
    } else {
      final st = ref.read(myHomeCookingNotifierProvider);
      final msg = st is MyHomeCookingError ? st.message : l10n.chefBookingCancelFailed;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    }
  }

  Future<void> _completeHomeCookingCardPayment(String requestId, String method) async {
    final l10n = AppLocalizations.of(context);
    setState(() => _busy = true);
    try {
      final init =
          await ref.read(vendorsRepositoryProvider).initiateHomeCookingCardPayment(requestId, method);
      if (!mounted) return;
      final paymentId = init['id']?.toString();
      if (paymentId == null || paymentId.isEmpty) {
        throw Exception(l10n.isAr ? 'استجابة غير صالحة من الخادم' : 'Invalid server response');
      }
      final secret = init['clientSecret']?.toString();
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(l10n.homeCookingCardPaymentTitle),
          content: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (secret != null && secret.isNotEmpty) ...[
                  SelectableText(secret, style: TextStyles.bodySmall),
                  Gaps.smV,
                ],
                Text(l10n.homeCookingCardPaymentHint, style: TextStyles.bodySmall),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(l10n.homeCookingCardCompleteButton),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
      await ref.read(paymentsRepositoryProvider).confirmPayment(
            paymentId,
            'client_confirmed_${DateTime.now().millisecondsSinceEpoch}',
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.homeCookingCardSuccess)),
      );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _declarePayment(
    String id, {
    required String paymentMethod,
    String? paymentReference,
    String? notes,
  }) async {
    final l10n = AppLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await ref.read(vendorsRepositoryProvider).declareHomeCookingPayment(
            id,
            paymentMethod: paymentMethod,
            paymentReference: paymentReference,
            notes: notes,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            paymentMethod == 'cash' ? l10n.homeCookingCashDeclareSuccess : l10n.homeCookingTransferDeclaredSuccess,
          ),
        ),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      final msg = e is NetworkException
          ? e.message
          : (e is DioException && e.error is NetworkException)
              ? (e.error as NetworkException).message
              : e.toString();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmStcPayment(String id) async {
    final l10n = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.homeCookingTransferDeclaredButton),
        content: Text(
          l10n.stcBankTransferConfirmDialogMessage,
          style: TextStyles.bodyMedium,
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(l10n.homeCookingTransferDeclaredButton),
          ),
        ],
      ),
    );
    if (go != true || !mounted) return;
    await _declarePayment(
      id,
      paymentMethod: 'stc_bank',
      paymentReference: AppFeatures.paymentRefTransferDeclared,
    );
  }

  Future<void> _declareCashPaid(String id) async {
    final l10n = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.homeCookingCashPaidButton),
        content: Text(l10n.homeCookingCashOpenUntilPaid, style: TextStyles.bodyMedium),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(l10n.homeCookingCashPaidButton),
          ),
        ],
      ),
    );
    if (go != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(vendorsRepositoryProvider).declareCashPaid(id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.homeCookingCashPaidSuccess)),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      final msg = e is NetworkException
          ? e.message
          : (e is DioException && e.error is NetworkException)
              ? (e.error as NetworkException).message
              : e.toString();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool _isCashPayment(Map<String, dynamic> row) {
    final method = row['paymentMethod'] ?? row['payment_method'];
    if (method?.toString().toLowerCase() == 'cash') return true;
    final ref = row['paymentReference'] ?? row['payment_reference'];
    final r = ref?.toString().toLowerCase() ?? '';
    return r == 'cash' || r == 'تم الدفع';
  }

  Future<void> _showDeclareCashDialog(String id) async {
    final l10n = AppLocalizations.of(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.homeCookingCashDeclareTitle),
        content: Text(l10n.homeCookingCashDeclareMessage, style: TextStyles.bodyMedium),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l10n.cancel)),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l10n.homeCookingPayCash)),
        ],
      ),
    );
    if (go != true || !mounted) return;
    await _declarePayment(id, paymentMethod: 'cash');
  }

  String? _paymentMethodLabel(AppLocalizations l10n, dynamic method) {
    final m = method?.toString().toLowerCase();
    if (m == 'stc_bank') return l10n.homeCookingPaymentMethodStc;
    if (m == 'cash') return l10n.homeCookingPaymentMethodCash;
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(l10n.myHomeCookingRequests, style: TextStyles.titleLarge),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _loadError != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(Insets.lg),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(l10n.homeCookingLoadError, textAlign: TextAlign.center),
                        Gaps.mdV,
                        TextButton(onPressed: _load, child: Text(l10n.retry)),
                      ],
                    ),
                  ),
                )
              : _buildBody(context, l10n, _row!),
    );
  }

  Widget _buildBody(BuildContext context, AppLocalizations l10n, Map<String, dynamic> row) {
    final id = _stringField(row, 'id', 'id') ?? '';
    final status = _stringField(row, 'status', 'status');
    final date = _stringField(row, 'scheduledDate', 'scheduled_date') ?? '';
    final time = _stringField(row, 'scheduledTime', 'scheduled_time') ?? '';
    final guests = row['guestsCount'] ?? row['guests_count'];
    final quoted = row['quotedAmount'] ?? row['quoted_amount'];
    final quoteNotes = row['quoteNotes'] ?? row['quote_notes'];
    final notes = row['notes'] as String?;
    final delivery = row['delivery'];
    final custom = row['customDishNames'] ?? row['custom_dish_names'];
    final payRef = row['paymentReference'] ?? row['payment_reference'];
    final paymentMethod = row['paymentMethod'] ?? row['payment_method'];
    final progressSteps = EventRequestProgressTimeline.parseSteps(row['progressSteps']);
    final cashPaidDeclared = row['cashPaidDeclaredAt'] ?? row['cash_paid_declared_at'];
    final isCash = _isCashPayment(row);
    final handoverNotes = row['handoverNotes'] ?? row['handover_notes'];
    final completionCode =
        row['completionCertificateCode'] ?? row['completion_certificate_code'];

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(Insets.lg),
        children: [
          Text(_vendorName(row), style: TextStyles.titleMedium),
          Gaps.smV,
          Text(
            _statusLabel(l10n, status),
            style: TextStyles.labelLarge.copyWith(
              color: status == 'completed' ? SemanticColors.success : AppColors.primary,
            ),
          ),
          Gaps.mdV,
          Text('$date · $time', style: TextStyles.bodyMedium),
          if (guests != null) ...[
            Gaps.smV,
            Text('${l10n.guestsCount}: $guests', style: TextStyles.bodySmall),
          ],
          if (delivery is bool) ...[
            Gaps.smV,
            Text(
              delivery ? l10n.homeCookingDeliveryYes : l10n.homeCookingDeliveryNo,
              style: TextStyles.bodySmall,
            ),
          ],
          if (custom != null && custom.toString().trim().isNotEmpty) ...[
            Gaps.smV,
            Text(custom.toString(), style: TextStyles.bodySmall),
          ],
          if (notes != null && notes.trim().isNotEmpty) ...[
            Gaps.smV,
            Text(notes, style: TextStyles.bodySmall),
          ],
          if (quoted != null && quoted.toString().isNotEmpty) ...[
            Gaps.mdV,
            Text('${l10n.homeCookingQuotedAmount}: ${quoted.toString()} ر.س', style: TextStyles.bodyLarge),
          ],
          if (quoteNotes != null && quoteNotes.toString().trim().isNotEmpty) ...[
            Gaps.xsV,
            Text('${l10n.homeCookingQuoteNotes}: ${quoteNotes.toString()}', style: TextStyles.bodySmall),
          ],
          if (_paymentMethodLabel(l10n, paymentMethod) != null) ...[
            Gaps.mdV,
            Text(
              '${l10n.homeCookingPaymentMethodLabel}: ${_paymentMethodLabel(l10n, paymentMethod)}',
              style: TextStyles.bodySmall,
            ),
          ],
          if (payRef != null &&
              payRef.toString().trim().isNotEmpty &&
              paymentMethod?.toString().toLowerCase() != 'cash') ...[
            Gaps.xsV,
            Text('${l10n.homeCookingPaymentReferenceLabel}: $payRef', style: TextStyles.bodySmall),
          ],
          if (progressSteps.isNotEmpty) ...[
            Gaps.lgV,
            EventRequestProgressTimeline(steps: progressSteps, l10n: l10n),
          ],
          if (handoverNotes != null && handoverNotes.toString().trim().isNotEmpty) ...[
            Gaps.mdV,
            Text(handoverNotes.toString(), style: TextStyles.bodySmall),
          ],
          if (status == 'completed' &&
              completionCode != null &&
              completionCode.toString().isNotEmpty) ...[
            Gaps.lgV,
            Text(l10n.homeCookingCompletionCertificate, style: TextStyles.titleSmall),
            Gaps.smV,
            SelectableText(
              completionCode.toString(),
              style: TextStyles.headlineSmall.copyWith(
                fontWeight: FontWeight.bold,
                letterSpacing: 0.5,
              ),
            ),
            Gaps.smV,
            Text(l10n.homeCookingCompletionCertificateHint, style: TextStyles.bodySmall),
          ],
          if (status == 'completed') ...[
            Gaps.lgV,
            FilledButton.tonal(
              onPressed: _busy
                  ? null
                  : () => context.push(
                        '${RouteNames.rating}/$id?subjectType=event_request',
                      ),
              child: Text(l10n.rateServiceAction),
            ),
            Gaps.smV,
            OutlinedButton(
              onPressed: _busy
                  ? null
                  : () => context.push(
                        '${RouteNames.serviceQualityTicket}?subjectType=event_request&subjectId=$id',
                      ),
              child: Text(l10n.reportQualityAction),
            ),
          ],
          if (status == 'handed_over') ...[
            Gaps.lgV,
            FilledButton(
              onPressed: _busy ? null : () => _showConfirmReceiptDialog(id),
              child: Text(l10n.homeCookingConfirmReceiptButton),
            ),
          ],
          if (status == 'quoted') ...[
            Gaps.lgV,
            if (AppFeatures.electronicPaymentEnabled) ...[
              Text(l10n.homeCookingCardPaymentTitle, style: TextStyles.titleSmall),
              Gaps.smV,
              Text(l10n.homeCookingCardPaymentHint, style: TextStyles.bodySmall),
              Gaps.mdV,
              Wrap(
                spacing: Insets.sm,
                runSpacing: Insets.sm,
                children: [
                  OutlinedButton(
                    onPressed: _busy ? null : () => _completeHomeCookingCardPayment(id, 'mada'),
                    child: Text(l10n.homeCookingCardPayMada),
                  ),
                  OutlinedButton(
                    onPressed: _busy ? null : () => _completeHomeCookingCardPayment(id, 'apple_pay'),
                    child: Text(l10n.homeCookingCardPayApple),
                  ),
                  OutlinedButton(
                    onPressed: _busy ? null : () => _completeHomeCookingCardPayment(id, 'stc_pay'),
                    child: Text(l10n.homeCookingCardPayStc),
                  ),
                ],
              ),
              Gaps.lgV,
              Text(l10n.homeCookingDeclarePaymentHint, style: TextStyles.bodySmall),
              Gaps.mdV,
              FilledButton(
                onPressed: _busy ? null : () => _confirmStcPayment(id),
                child: Text(l10n.homeCookingDeclarePayment),
              ),
            ] else ...[
              if (AppFeatures.useStcBankMobileTransfer) ...[
                StcBankMobileTransferPanel(
                  l10n: l10n,
                  vendorName: vendorNameFromRow(row),
                  vendorMobile: vendorMobileFromRow(row),
                  amountLabel: quoted != null && quoted.toString().isNotEmpty
                      ? '${quoted.toString()} ر.س'
                      : null,
                ),
                Gaps.mdV,
                FilledButton(
                  onPressed: _busy ? null : () => _confirmStcPayment(id),
                  child: Text(l10n.homeCookingTransferDeclaredButton),
                ),
              ] else ...[
                Text(
                  l10n.paymentTransferTemporarilyDisabled,
                  style: TextStyles.bodyMedium.copyWith(color: AppColors.textSecondary),
                ),
              ],
              if (AppFeatures.cashPaymentEnabled) ...[
                Gaps.smV,
                OutlinedButton(
                  onPressed: _busy ? null : () => _showDeclareCashDialog(id),
                  child: Text(l10n.homeCookingPayCash),
                ),
              ],
            ],
          ],
          if (status == 'payment_pending' && isCash) ...[
            Gaps.mdV,
            Text(
              l10n.homeCookingCashAwaitingVendorAccept,
              style: TextStyles.bodySmall.copyWith(color: AppColors.textSecondary),
            ),
          ],
          if (isCash &&
              (status == 'accepted' || status == 'ready' || status == 'handed_over') &&
              cashPaidDeclared == null) ...[
            Gaps.lgV,
            Text(l10n.homeCookingCashOpenUntilPaid, style: TextStyles.bodySmall),
            Gaps.smV,
            FilledButton(
              onPressed: _busy ? null : () => _declareCashPaid(id),
              child: Text(l10n.homeCookingCashPaidButton),
            ),
          ],
          if (_canCancel(status) && id.isNotEmpty) ...[
            Gaps.mdV,
            OutlinedButton(
              onPressed: _busy ? null : () => _confirmCancel(id),
              child: Text(l10n.chefBookingCancelButton),
            ),
          ],
        ],
      ),
    );
  }
}
