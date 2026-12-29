import 'package:vendor_app/modules/multi_category/multi_category_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:vendor_app/core/theme/design_system.dart';
import 'package:vendor_app/core/localization/app_localizations.dart';
import 'package:vendor_app/core/utils/formatters.dart';
import 'package:vendor_app/core/di/providers.dart';
import 'package:vendor_app/modules/event_requests/data/models/private_event_request_dto.dart';
import 'package:vendor_app/modules/event_requests/presentation/providers/event_requests_state.dart';

/// شاشة طلبات المناسبات — عرض الطلبات وقبول/رفض.
class EventRequestsScreen extends ConsumerStatefulWidget {
  const EventRequestsScreen({super.key, this.focusRequestId});

  final String? focusRequestId;

  @override
  ConsumerState<EventRequestsScreen> createState() =>
      _EventRequestsScreenState();
}

class _EventRequestsScreenState extends ConsumerState<EventRequestsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(eventRequestsNotifierProvider.notifier).load();
    });
  }

  String _eventTypeLabel(AppLocalizations l10n, String type) {
    switch (type) {
      case 'wedding':
        return l10n.eventTypeWedding;
      case 'graduation':
        return l10n.eventTypeGraduation;
      case 'henna':
        return l10n.eventTypeHenna;
      case 'engagement':
        return l10n.eventTypeEngagement;
      case 'other':
        return l10n.eventTypeOther;
      default:
        return type;
    }
  }

  String _serviceTypeLabel(AppLocalizations l10n, String type) {
    switch (type) {
      case 'buffet':
        return l10n.eventOfferBuffet;
      case 'desserts':
        return l10n.eventOfferDesserts;
      case 'drinks':
        return l10n.eventOfferDrinks;
      case 'staff':
        return l10n.eventOfferStaff;
      default:
        return type;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(eventRequestsNotifierProvider);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        foregroundColor: AppColors.textPrimary,
        elevation: 0,
        title: Text(
          l10n.eventRequests,
          style: TextStyles.headlineSmall.copyWith(color: AppColors.textPrimary),
        ),
      ),
      body: switch (state) {
        EventRequestsInitial() || EventRequestsLoading() => const Center(
            child: CircularProgressIndicator(),
          ),
        EventRequestsError(:final message) => Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(message, textAlign: TextAlign.center),
                Gaps.mdV,
                TextButton(
                  onPressed: () =>
                      ref.read(eventRequestsNotifierProvider.notifier).load(),
                  child: Text(l10n.retry),
                ),
              ],
            ),
          ),
        EventRequestsActioning() => const Center(child: CircularProgressIndicator()),
        EventRequestsLoaded(:final requests) => requests.isEmpty
            ? Center(
                child: Text(
                  l10n.noEventRequests,
                  style: TextStyles.bodyLarge.copyWith(
                    color: AppColors.textSecondary,
                  ),
                ),
              )
            : RefreshIndicator(
                onRefresh: () =>
                    ref.read(eventRequestsNotifierProvider.notifier).load(),
                child: ListView.builder(
                  padding: EdgeInsets.all(Insets.lg),
                  itemCount: requests.length,
                  itemBuilder: (context, index) {
                    final req = focusFirst(requests, widget.focusRequestId, (r) => r.id)[index];
                    return _EventRequestTile(
                      highlighted: widget.focusRequestId == req.id,
                      request: req,
                      eventLabel: _eventTypeLabel(l10n, req.eventType),
                      guestsLabel: l10n.guestsCount(req.guestsCount),
                      serviceLabel: (t) => _serviceTypeLabel(l10n, t),
                      onAccept: () => _accept(req.id),
                      onReject: () => _reject(req.id),
                      onQuote: (amount) => ref.read(eventRequestsNotifierProvider.notifier).quote(req.id, amount).then((_) => null),
                      onReady: () => ref.read(eventRequestsNotifierProvider.notifier).markReady(req.id).then((_) => null),
                      onHandover: () => ref.read(eventRequestsNotifierProvider.notifier).handover(req.id).then((_) => null),
                    );
                  },
                ),
              ),
      },
    );
  }

  Future<void> _accept(String id) async {
    final ok =
        await ref.read(eventRequestsNotifierProvider.notifier).accept(id);
    if (!mounted) return;
    if (ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(AppLocalizations.of(context).accept),
          backgroundColor: SemanticColors.success,
        ),
      );
    } else {
      final state = ref.read(eventRequestsNotifierProvider);
      if (state is EventRequestsError && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(state.message),
            backgroundColor: SemanticColors.error,
          ),
        );
      }
    }
  }

  Future<void> _reject(String id) async {
    final ok =
        await ref.read(eventRequestsNotifierProvider.notifier).reject(id);
    if (!mounted) return;
    if (ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(AppLocalizations.of(context).reject),
          backgroundColor: AppColors.textSecondary,
        ),
      );
    } else {
      final state = ref.read(eventRequestsNotifierProvider);
      if (state is EventRequestsError && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(state.message),
            backgroundColor: SemanticColors.error,
          ),
        );
      }
    }
  }
}

class _EventRequestTile extends StatelessWidget {
  const _EventRequestTile({
    required this.request,
    required this.eventLabel,
    required this.guestsLabel,
    required this.serviceLabel,
    required this.onAccept,
    required this.onReject,
    required this.onQuote,
    required this.onReady,
    required this.onHandover,
    this.highlighted = false,
  });

  final PrivateEventRequestDto request;
  final String eventLabel;
  final String guestsLabel;
  final String Function(String) serviceLabel;
  final VoidCallback onAccept;
  final VoidCallback onReject;
  final Future<void> Function(num amount) onQuote;
  final Future<void> Function() onReady;
  final Future<void> Function() onHandover;
  final bool highlighted;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final canAct = request.status == 'pending';
    final userName = request.user?.name ?? request.user?.phone ?? '—';
    final addressStr = request.address != null
        ? '${request.address!.streetAddress ?? ''} ${request.address!.city ?? ''}'
            .trim()
        : '';

    return Card(
      margin: EdgeInsets.only(bottom: Insets.md),
      color: highlighted ? AppColors.surfaceElevated : null,
      child: Padding(
        padding: EdgeInsets.all(Insets.lg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    eventLabel,
                    style: TextStyles.bodyLarge.copyWith(
                      color: AppColors.textPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                _StatusChip(status: request.status),
              ],
            ),
            Gaps.smV,
            Text('رقم الحجز: ${request.id}', style: TextStyles.bodySmall.copyWith(color: AppColors.textSecondary)),
            if (request.offerTitle != null) Text('الباقة: ${request.offerTitle}'),
            if (request.offerId != null) Text('معرّف الباقة: ${request.offerId}'),
            if (request.offerUnit != null) Text('الوحدة: ${request.offerUnit}'),
            if (request.offerTerms != null || request.quotedAmount != null)
              Text(
                'الشروط: ${Formatters.bookingTermsSummary(offerTerms: request.offerTerms, quotedAmount: request.quotedAmount, offerUnit: request.offerUnit, status: request.status, priceMode: request.priceMode)}',
              ),
            if (request.quotedAmount != null) Text('المبلغ: ${request.quotedAmount}'),
            if (request.quoteVersion != null) Text('نسخة العرض: ${request.quoteVersion}'),
            if (request.customerPrompt != null) Text(request.customerPrompt!),
            Text(
              userName,
              style: TextStyles.bodyMedium.copyWith(
                color: AppColors.textSecondary,
              ),
            ),
            Text(
              '${request.eventDate} ${request.eventTime}',
              style: TextStyles.bodySmall.copyWith(
                color: AppColors.textSecondary,
              ),
            ),
            Text(
              guestsLabel,
              style: TextStyles.bodySmall.copyWith(
                color: AppColors.textSecondary,
              ),
            ),
            if (request.services.isNotEmpty) ...[
              Gaps.smV,
              Text(
                request.services
                    .map((s) => '${serviceLabel(s.serviceType)}: ${s.guestsCount}')
                    .join(' • '),
                style: TextStyles.bodySmall.copyWith(
                  color: AppColors.textSecondary,
                ),
              ),
            ],
            if (addressStr.isNotEmpty)
              Text(
                addressStr,
                style: TextStyles.bodySmall.copyWith(
                  color: AppColors.textSecondary,
                ),
              ),
            if (request.notes != null && request.notes!.isNotEmpty)
              Text(
                request.notes!,
                style: TextStyles.bodySmall.copyWith(
                  color: AppColors.textSecondary,
                ),
              ),
            if (canAct) ...[
              Gaps.mdV,
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  TextButton(
                    onPressed: onReject,
                    style: TextButton.styleFrom(
                      foregroundColor: SemanticColors.error,
                    ),
                    child: Text(l10n.reject),
                  ),
                  Gaps.smH,
                  ElevatedButton(
                    onPressed: onAccept,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: SemanticColors.success,
                    ),
                    child: Text(l10n.accept),
                  ),
                ],
              ),
            ],
            if ((request.status == 'accepted' || request.status == 'quoted') && request.priceMode == 'quote') ...[
              Gaps.mdV,
              TextButton(
                onPressed: () async {
                  final controller = TextEditingController();
                  final amount = await showDialog<num>(
                    context: context,
                    builder: (ctx) => AlertDialog(
                      title: const Text('إرسال عرض السعر'),
                      content: TextField(controller: controller, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'المبلغ')),
                      actions: [
                        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
                        TextButton(
                          onPressed: () => Navigator.pop(ctx, num.tryParse(controller.text)),
                          child: const Text('إرسال'),
                        ),
                      ],
                    ),
                  );
                  if (amount != null) await onQuote(amount);
                },
                child: const Text('إرسال عرض السعر'),
              ),
            ],
            if (request.status == 'confirmed')
              TextButton(onPressed: onReady, child: const Text('جاهز')),
            if (request.status == 'ready')
              TextButton(onPressed: onHandover, child: const Text('تم التسليم')),
          ],
        ),
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    String label;
    Color color;
    switch (status) {
      case 'pending':
        label = l10n.eventStatusPending;
        color = SemanticColors.warning;
        break;
      case 'accepted':
        label = l10n.accept;
        color = SemanticColors.success;
        break;
      case 'rejected':
        label = l10n.reject;
        color = SemanticColors.error;
        break;
      default:
        label = status;
        color = AppColors.textSecondary;
    }
    return Container(
      padding: EdgeInsets.symmetric(horizontal: Insets.sm, vertical: Insets.xs),
      decoration: BoxDecoration(
        color: color.withOpacity(0.2),
        borderRadius: AppRadius.smAll,
      ),
      child: Text(
        label,
        style: TextStyles.bodySmall.copyWith(
          color: color,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
