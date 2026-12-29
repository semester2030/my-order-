import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/di/providers.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/theme/design_system.dart';
import '../../../../core/utils/formatters.dart';
import '../../domain/repositories/vendors_repo.dart';

class MyPrivateEventRequestsScreen extends ConsumerStatefulWidget {
  const MyPrivateEventRequestsScreen({super.key});

  @override
  ConsumerState<MyPrivateEventRequestsScreen> createState() => _MyPrivateEventRequestsScreenState();
}

class _MyPrivateEventRequestsScreenState extends ConsumerState<MyPrivateEventRequestsScreen> {
  late Future<List<Map<String, dynamic>>> _future;

  @override
  void initState() {
    super.initState();
    _future = ref.read(vendorsRepositoryProvider).getMyPrivateEventRequests();
  }

  String _statusLabel(Map<String, dynamic> item) {
    final status = item['status'] as String?;
    switch (status) {
      case 'pending':
        return 'بانتظار رد المطبخ';
      case 'accepted':
        return 'قبل المطبخ الطلب';
      case 'quoted':
        return 'بانتظار موافقتك على السعر';
      case 'payment_pending':
        return item['paymentDeclaredAt'] == null && item['nextActor'] == 'customer'
            ? 'بانتظار إعلان الدفع'
            : 'بانتظار تأكيد الإدارة';
      case 'confirmed':
        return 'مؤكد';
      case 'ready':
        return 'جاهز';
      case 'handed_over':
        return 'تم التسليم';
      case 'completed':
        return 'مكتمل';
      case 'rejected':
        return 'مرفوض';
      case 'cancelled':
        return 'ملغى';
      default:
        return status ?? '';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('حجوزات البوفيه والمناسبات')),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: _future,
        builder: (context, snapshot) {
          if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
          final items = snapshot.data!;
          if (items.isEmpty) return const Center(child: Text('لا توجد حجوزات مناسبات'));
          return ListView.separated(
            padding: const EdgeInsets.all(Insets.lg),
            itemCount: items.length,
            separatorBuilder: (_, __) => const SizedBox(height: 8),
            itemBuilder: (context, index) {
              final item = items[index];
              return ListTile(
                title: Text(item['offerTitle'] as String? ?? 'حجز مناسبة'),
                subtitle: Text('${item['id']}\n${_statusLabel(item)}'),
                isThreeLine: true,
                onTap: () => context.push('${RouteNames.myPrivateEventRequests}/${item['id']}'),
              );
            },
          );
        },
      ),
    );
  }
}

class MyPrivateEventRequestDetailScreen extends ConsumerStatefulWidget {
  const MyPrivateEventRequestDetailScreen({super.key, required this.requestId});
  final String requestId;

  @override
  ConsumerState<MyPrivateEventRequestDetailScreen> createState() => _MyPrivateEventRequestDetailScreenState();
}

class _MyPrivateEventRequestDetailScreenState extends ConsumerState<MyPrivateEventRequestDetailScreen> {
  Map<String, dynamic>? _request;
  String? _error;

  VendorsRepository get _repo => ref.read(vendorsRepositoryProvider);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await _repo.getMyPrivateEventRequestById(widget.requestId);
      if (mounted) setState(() => _request = data);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    }
  }

  Future<void> _act(String action) async {
    final request = _request;
    final body = action == 'accept-quote'
        ? {
            'quotedAmount': num.tryParse('${request?['quotedAmount']}') ?? request?['quotedAmount'],
            'quoteVersion': request?['quoteVersion'],
          }
        : null;
    try {
      await _repo.actOnMyPrivateEventRequest(widget.requestId, action, body: body);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    }
    await _load();
  }

  bool _canDeclarePayment(Map<String, dynamic> request) {
    if (request['nextActor'] != 'customer') return false;
    if (request['paymentDeclaredAt'] != null) return false;
    if (!(num.tryParse('${request['quotedAmount']}') != null && (num.tryParse('${request['quotedAmount']}') ?? 0) > 0)) return false;
    if (request['status'] == 'accepted' && request['priceMode'] != 'quote') return true;
    return request['status'] == 'payment_pending' && request['priceMode'] == 'quote';
  }

  String _customerStatus(Map<String, dynamic> request) {
    if (request['status'] == 'payment_pending' && request['paymentDeclaredAt'] == null) {
      return 'بانتظار إعلان الدفع';
    }
    if (request['status'] == 'payment_pending') return 'بانتظار تأكيد الإدارة';
    return '${request['status']}';
  }

  @override
  Widget build(BuildContext context) {
    final request = _request;
    return Scaffold(
      appBar: AppBar(title: const Text('تفاصيل حجز المناسبة')),
      body: request == null
          ? Center(child: _error == null ? const CircularProgressIndicator() : Text(_error!))
          : ListView(
              padding: const EdgeInsets.all(Insets.lg),
              children: [
                Text('رقم الحجز: ${request['id']}'),
                Text('الحالة: ${_customerStatus(request)}'),
                Text('الباقة: ${request['offerTitle'] ?? '—'}'),
                Text('معرّف الباقة: ${request['offerId'] ?? '—'}'),
                Text('الوحدة: ${request['offerUnit'] ?? '—'}'),
                Text('الشروط: ${Formatters.bookingTermsSummary(offerTerms: request['offerTerms'] as String?, quotedAmount: request['quotedAmount'], offerUnit: request['offerUnit'] as String?, status: request['status'] as String?, priceMode: request['priceMode'] as String?)}'),
                Text('الموعد: ${request['eventDate']} ${request['eventTime']}'),
                Text('الضيوف: ${request['guestsCount']}'),
                if (request['quotedAmount'] != null) Text('المبلغ: ${request['quotedAmount']}'),
                if (request['quoteVersion'] != null) Text('نسخة العرض: ${request['quoteVersion']}'),
                if (request['customerPrompt'] != null) Text('${request['customerPrompt']}'),
                if (request['priceMode'] == 'priced')
                  const Text('قبول المطبخ يؤكد الطلب ولا يسجّل دفعًا.'),
                if (request['status'] == 'accepted' && request['priceMode'] == 'quote' && request['quotedAmount'] == null)
                  const Text('بانتظار أن يحدد المطبخ السعر.'),
                const SizedBox(height: 16),
                if (request['status'] == 'quoted')
                  FilledButton(
                    onPressed: () => _act('accept-quote'),
                    child: const Text('الموافقة على العرض'),
                  ),
                if (_canDeclarePayment(request))
                  FilledButton(onPressed: () => _act('declare-payment'), child: const Text('إعلان الدفع')),
                if (request['status'] == 'payment_pending' && request['paymentDeclaredAt'] != null)
                  const Text('أُعلن الدفع. بانتظار تأكيد الإدارة.'),
                if (request['status'] == 'handed_over')
                  FilledButton(onPressed: () => _act('complete'), child: const Text('تأكيد الاستلام')),
                if (!['rejected', 'cancelled', 'completed', 'handed_over'].contains(request['status']))
                  TextButton(onPressed: () => _act('cancel'), child: const Text('إلغاء الحجز')),
              ],
            ),
    );
  }
}
