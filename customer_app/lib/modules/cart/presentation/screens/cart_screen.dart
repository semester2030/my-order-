import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/theme/design_system.dart';
import '../../../../core/routing/route_names.dart';
import '../../../../core/widgets/error_state.dart';
import '../../../../core/widgets/loading_view.dart';
import '../../../../core/widgets/empty_state.dart';
import '../../../../core/widgets/app_bottom_navigation_bar.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/storage/storage_keys.dart';
import '../../checkout_attempt.dart';
import '../../checkout_cart_snapshot.dart';
import '../../domain/entities/cart.dart';
import '../../../../core/errors/network_exceptions.dart';
import '../providers/cart_notifier.dart';
import '../widgets/cart_item_row.dart';
import '../widgets/cart_summary.dart';
import '../widgets/checkout_button.dart';
import '../widgets/checkout_details_sheet.dart';
import '../../../../core/di/providers.dart';

class CartScreen extends ConsumerStatefulWidget {
  const CartScreen({super.key});

  @override
  ConsumerState<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends ConsumerState<CartScreen> {
  CheckoutAttempt? _attempt;
  bool _checkingOut = false;
  String? _recoveredOrderNumber;
  double? _recoveredAmount;
  String? _recoveredOrderId;
  bool _restoreUnknown = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await ref.read(cartNotifierProvider.notifier).loadCart();
      await _reconcileCheckout();
    });
  }

  Future<String?> _currentUserId() {
    return ref.read(localStorageProvider).getString(StorageKeys.userId);
  }

  Future<void> _reconcileCheckout() async {
    final userId = await _currentUserId();
    if (userId == null || userId.isEmpty) return;
    final storage = ref.read(localStorageProvider);
    final attempt = CheckoutAttempt.fromJson(
      await storage.getString('cart_checkout_attempt_$userId'),
      userId,
    );
    if (attempt == null) return;
    _attempt = attempt;
    try {
      final order = await ref.read(ordersRepositoryProvider).getCheckoutIntent(attempt.idempotencyKey);
      await storage.remove(attempt.storageKey);
      if (!mounted) return;
      setState(() {
        _recoveredOrderId = order.id;
        _recoveredOrderNumber = order.orderNumber;
        _recoveredAmount = order.total;
        _attempt = null;
        _restoreUnknown = false;
      });
    } catch (error) {
      final status = error is NetworkException ? error.statusCode : null;
      if (status == 404) {
        final cart = _loadedCart();
        final sameCart = cart != null &&
            cart.isNotEmpty &&
            attempt.matchesCart(cartId: cart.id, reviewFingerprint: cart.reviewFingerprint);
        if (!sameCart) {
          // السلة الحالية شراء مستقل. لا تُربط بمحاولة سابقة غير محفوظة.
          if (!mounted) return;
          setState(() {
            _attempt = attempt;
            _restoreUnknown = false;
          });
          return;
        }
        if (!mounted) return;
        setState(() {
          _attempt = attempt;
          _restoreUnknown = false;
        });
        return;
      }
      // انقطاع مؤقت أو حفظ ما زال جاريًا. لا يُحسم مصير العملية.
      if (!mounted) return;
      setState(() {
        _attempt = attempt;
        _restoreUnknown = true;
      });
    }
  }

  Cart? _loadedCart() {
    return ref.read(cartNotifierProvider).maybeWhen(
          loaded: (cart) => cart,
          orElse: () => null,
        );
  }

  Future<void> _persistAttempt(CheckoutAttempt attempt) async {
    await ref.read(localStorageProvider).saveString(attempt.storageKey, jsonEncode(attempt.toJson()));
  }

  Future<void> _handleCheckout() async {
    if (!mounted || _checkingOut) return;

    final cartState = ref.read(cartNotifierProvider);
    await cartState.when(
      initial: () async {},
      loading: () async {},
      loaded: (cart) async {
        if (cart.isEmpty) {
          if (!mounted) return;
          final l10n = AppLocalizations.of(context);
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(l10n.cartEmpty),
              backgroundColor: AppColors.warning,
            ),
          );
          return;
        }

        final addressesRepo = ref.read(addressesRepositoryProvider);
        final defaultAddress = await addressesRepo.getDefaultAddress();

        if (!mounted) return;
        await CheckoutDetailsSheet.show(
          context,
          defaultAddress: defaultAddress,
          onSelectAddress: () {
            Navigator.of(context).pop();
            context.push(RouteNames.selectAddressMap);
          },
          onContinue: ({
            required String addressId,
            String? notes,
            String? requestedReadyAt,
            String? orderType,
          }) async {
            setState(() => _checkingOut = true);
            try {
              final userId = await _currentUserId() ?? 'anonymous';
              final snapshot = CheckoutCartSnapshot.fromCart(cart);
              final sameAttempt = _attempt != null &&
                  _attempt!.userId == userId &&
                  _attempt!.addressId == addressId &&
                  (_attempt!.notes ?? '') == (notes ?? '') &&
                  (_attempt!.requestedReadyAt ?? '') == (requestedReadyAt ?? '') &&
                  (_attempt!.orderType ?? 'ready_now') == (orderType ?? 'ready_now') &&
                  _attempt!.matchesCart(
                    cartId: cart.id,
                    reviewFingerprint: cart.reviewFingerprint,
                  );
              final attempt = sameAttempt
                  ? _attempt!
                  : CheckoutAttempt(
                      userId: userId,
                      idempotencyKey: 'checkout-${DateTime.now().microsecondsSinceEpoch}',
                      addressId: addressId,
                      notes: notes,
                      requestedReadyAt: requestedReadyAt,
                      orderType: orderType,
                      cartId: snapshot.cartId,
                      reviewFingerprint: snapshot.reviewFingerprint,
                      reviewTotal: snapshot.reviewTotal,
                      snapshot: snapshot,
                    );
              _attempt = attempt;
              await _persistAttempt(attempt);
              final order = await ref.read(ordersRepositoryProvider).createOrder(
                    addressId,
                    notes: notes,
                    requestedReadyAt: requestedReadyAt,
                    orderType: orderType,
                    idempotencyKey: attempt.idempotencyKey,
                    cartSnapshot: attempt.snapshot ?? snapshot,
                  );
              await ref.read(localStorageProvider).remove(attempt.storageKey);
              _attempt = null;
              if (!mounted) return;
              context.push(
                '${RouteNames.payment}/${order.id}',
                extra: {'amount': order.total},
              );
            } catch (e) {
              if (!mounted) return;
              await _reconcileCheckout();
              if (_recoveredOrderId != null) return;
              await ref.read(cartNotifierProvider.notifier).loadCart();
              if (_restoreUnknown) return;
              final l10n = AppLocalizations.of(context);
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text('${l10n.createOrderFailed}: ${e.toString()}'),
                  backgroundColor: SemanticColors.error,
                ),
              );
            } finally {
              if (mounted) setState(() => _checkingOut = false);
            }
          },
        );
      },
      error: (_) async {},
    );
  }

  Future<void> _acceptReview(Cart cart) async {
    try {
      await ref.read(cartNotifierProvider.notifier).acceptCartChanges(cart);
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تغيّرت السلة أثناء المراجعة. راجع القيم الجديدة ثم وافق أو ارفض.')),
      );
    }
  }

  Widget _recoveredBanner() {
    if (_recoveredOrderNumber == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.all(Insets.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'تم حفظ الطلب $_recoveredOrderNumber بمبلغ ${_recoveredAmount?.toStringAsFixed(2) ?? '—'} SAR',
            style: TextStyles.titleMedium,
          ),
          Gaps.smV,
          FilledButton(
            onPressed: _recoveredOrderId == null
                ? null
                : () => context.push('${RouteNames.payment}/$_recoveredOrderId', extra: {'amount': _recoveredAmount}),
            child: const Text('عرض الطلب المحفوظ'),
          ),
        ],
      ),
    );
  }

  Widget _restoreBanner() {
    if (!_restoreUnknown || _recoveredOrderNumber != null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.all(Insets.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'تعذّر التحقق الآن من محاولة التأكيد السابقة. السلة الحالية لم تُربط بتلك المحاولة.',
            style: TextStyles.bodyMedium,
          ),
          Gaps.smV,
          OutlinedButton(
            onPressed: () => _reconcileCheckout(),
            child: const Text('إعادة الاستعلام'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final cartState = ref.watch(cartNotifierProvider);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Text(
          l10n.cart,
          style: TextStyles.headlineMedium,
        ),
        actions: [
          cartState.when(
            initial: () => const SizedBox.shrink(),
            loading: () => const SizedBox.shrink(),
            loaded: (cart) {
              if (cart.isNotEmpty) {
                return IconButton(
                  icon: const Icon(Icons.delete_outline),
                  onPressed: () async {
                    final confirm = await showDialog<bool>(
                      context: context,
                      builder: (context) => AlertDialog(
                        title: Text(l10n.clearCartTitle),
                        content: Text(l10n.clearCartConfirm),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.of(context).pop(false),
                            child: Text(l10n.cancel),
                          ),
                          TextButton(
                            onPressed: () => Navigator.of(context).pop(true),
                            style: TextButton.styleFrom(
                              foregroundColor: AppColors.error,
                            ),
                            child: Text(l10n.clearCart),
                          ),
                        ],
                      ),
                    );

                    if (confirm == true && mounted) {
                      await ref.read(cartNotifierProvider.notifier).clearCart();
                    }
                  },
                );
              }
              return const SizedBox.shrink();
            },
            error: (_) => const SizedBox.shrink(),
          ),
        ],
      ),
      bottomNavigationBar: const AppBottomNavigationBar(currentIndex: 0),
      body: cartState.when(
        initial: () => const LoadingView(),
        loading: () => const LoadingView(),
        loaded: (cart) {
          if (cart.isEmpty) {
            if (_recoveredOrderNumber != null) {
              return _recoveredBanner();
            }
            if (_restoreUnknown) {
              return _restoreBanner();
            }
            return EmptyState(
              icon: Icons.shopping_cart_outlined,
              title: l10n.cartEmptyTitle,
              message: l10n.cartEmptyMessage,
              actionText: l10n.browseFeed,
              onAction: () => context.go(RouteNames.categories),
            );
          }

          return Column(
            children: [
              if (_recoveredOrderNumber != null) _recoveredBanner(),
              if (_restoreUnknown) _restoreBanner(),
              Expanded(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(Insets.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (cart.needsReview) ...[
                        Text(
                          'راجع السعر أو الوحدة أو التوفر قبل التأكيد. الإجمالي المحدّث ${cart.reviewTotal.toStringAsFixed(2)} SAR.',
                          style: TextStyles.bodyMedium.copyWith(color: AppColors.warning),
                        ),
                        Gaps.smV,
                        FilledButton(
                          onPressed: cart.items.any((item) => !item.available) ? null : () => _acceptReview(cart),
                          child: const Text('أوافق على السعر والوحدة الحاليين'),
                        ),
                        TextButton(
                          onPressed: () => ref.read(cartNotifierProvider.notifier).loadCart(),
                          child: const Text('أرفض السعر الحالي وأبقي السلة للمراجعة'),
                        ),
                        Gaps.lgV,
                      ],
                      ...cart.items.map(
                        (item) => CartItemRow(
                          item: item,
                          onQuantityChanged: (quantity) async {
                            await ref.read(cartNotifierProvider.notifier).updateCartItem(item.id, quantity);
                          },
                          onRemove: () async {
                            await ref.read(cartNotifierProvider.notifier).removeCartItem(item.id);
                          },
                        ),
                      ),
                      Gaps.lgV,
                      CartSummary(cart: cart),
                    ],
                  ),
                ),
              ),
              CheckoutButton(
                total: cart.needsReview ? cart.reviewTotal : cart.total,
                isLoading: _checkingOut,
                onPressed: cart.needsReview ? null : _handleCheckout,
              ),
            ],
          );
        },
        error: (message) => ErrorState(
          message: message,
          onRetry: () {
            ref.read(cartNotifierProvider.notifier).loadCart();
          },
        ),
      ),
    );
  }
}
