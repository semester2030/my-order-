import 'dart:convert';
import 'dart:io';


import 'package:customer_app/core/di/providers.dart';
import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/core/network/api_client.dart';
import 'package:customer_app/core/storage/local_storage.dart';
import 'package:customer_app/modules/addresses/domain/entities/address.dart';
import 'package:customer_app/modules/addresses/domain/repositories/addresses_repo.dart';
import 'package:customer_app/modules/cart/data/mappers/cart_mapper.dart';
import 'package:customer_app/modules/cart/data/models/cart_dto.dart';
import 'package:customer_app/modules/cart/domain/entities/cart.dart';
import 'package:customer_app/modules/cart/domain/repositories/cart_repo.dart';
import 'package:customer_app/modules/cart/presentation/screens/cart_screen.dart';
import 'package:customer_app/modules/feed/domain/entities/feed_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order.dart';
import 'package:customer_app/modules/orders/domain/entities/order_item.dart';
import 'package:customer_app/modules/orders/domain/entities/order_tracking.dart';
import 'package:customer_app/modules/orders/domain/repositories/orders_repo.dart';
import 'package:customer_app/modules/vendors/presentation/screens/my_private_event_requests_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _base = 'http://127.0.0.1:3001/api';

Future<Map<String, dynamic>> _req(
  String path, {
  String method = 'GET',
  String? token,
  Map<String, dynamic>? body,
}) async {
  final client = HttpClient();
  final request = await client.openUrl(method, Uri.parse('$_base$path'));
  request.headers.contentType = ContentType.json;
  if (token != null) request.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
  if (body != null) request.add(utf8.encode(jsonEncode(body)));
  final response = await request.close();
  final text = await utf8.decodeStream(response);
  client.close();
  final decoded = text.isEmpty ? <String, dynamic>{} : jsonDecode(text);
  return {'status': response.statusCode, 'data': decoded};
}

class _CartRepo implements CartRepository {
  _CartRepo(this.cart);
  Cart cart;
  @override
  Future<Cart> getCart() async => cart;
  @override
  Future<Cart> addToCart(String menuItemId, int quantity, {String? idempotencyKey}) async => cart;
  @override
  Future<Cart> acceptCartChanges(Cart seen) async => cart;
  @override
  Future<Cart> updateCartItem(String itemId, int quantity) async => cart;
  @override
  Future<Cart> removeCartItem(String itemId) async => cart;
  @override
  Future<void> clearCart() async {}
}

class _FixtureOrdersRepo implements OrdersRepository {
  _FixtureOrdersRepo(this.orderNumber, this.total);
  final String orderNumber;
  final double total;
  int lookups = 0;

  Order _order() {
    lookups += 1;
    return Order(
      id: 'live-order',
      orderNumber: orderNumber,
      tracking: const OrderTracking(status: OrderStatus.pending),
      vendor: const Vendor(id: 'kitchen-a', name: 'مطبخ', rating: 0, ratingCount: 0, type: ''),
      address: const Address(
        id: 'addr',
        label: 'اختبار',
        streetAddress: 'موقع',
        city: 'الرياض',
        latitude: 24,
        longitude: 46,
        isDefault: true,
        isActive: true,
      ),
      items: [
        OrderItem(
          id: 'oi',
          menuItemId: 'kabsa',
          menuItem: const MenuItem(id: 'kabsa', name: 'كبسة', price: 165, isSignature: false),
          quantity: 1,
          price: 165,
          saleUnit: 'حصة',
        ),
      ],
      subtotal: total - 10,
      deliveryFee: 10,
      total: total,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
  }

  @override
  Future<Order> createOrder(String addressId, {String? notes, String? requestedReadyAt, String? orderType, String? idempotencyKey, cartSnapshot}) {
    throw Exception('الرد لم يصل');
  }

  @override
  Future<List<Order>> getOrders() async => [];

  @override
  Future<Order> getOrderDetails(String orderId) async => _order();

  @override
  Future<Order> getCheckoutIntent(String idempotencyKey) async => _order();

  @override
  Future<void> cancelOrder(String orderId) async {}
}

class _AddressesRepo implements AddressesRepository {
  @override
  Future<List<Address>> getAddresses() async => [];
  @override
  Future<Address?> getDefaultAddress() async => null;
  @override
  Future<Address> addAddress(Address address) => throw UnimplementedError();
  @override
  Future<Address> updateAddress(String id, Address address) => throw UnimplementedError();
  @override
  Future<void> deleteAddress(String id) async {}
  @override
  Future<void> setDefaultAddress(String id) async {}
}

class _LiveQuoteApi extends Fake implements ApiClient {
  _LiveQuoteApi(this.payload);
  final Map<String, dynamic> payload;
  @override
  Future<Response<T>> get<T>(String path, {Map<String, dynamic>? queryParameters, Options? options, CancelToken? cancelToken}) async {
    return Response<T>(requestOptions: RequestOptions(path: path), data: payload as T);
  }
}

Future<void> _pumpCart(WidgetTester tester, Cart cart, OrdersRepository orders, LocalStorage storage) async {
  final router = GoRouter(routes: [GoRoute(path: '/', builder: (_, __) => const CartScreen())]);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        localStorageProvider.overrideWithValue(storage),
        cartRepositoryProvider.overrideWithValue(_CartRepo(cart)),
        ordersRepositoryProvider.overrideWithValue(orders),
        addressesRepositoryProvider.overrideWithValue(_AddressesRepo()),
      ],
      child: MaterialApp.router(
        locale: const Locale('ar'),
        localizationsDelegates: const [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: const [Locale('ar'), Locale('en')],
        routerConfig: router,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  final live = Platform.environment['PHASE03_LIVE'] == '1';

  testWidgets('CartScreen shows the live server review total 175', (tester) async {
    final cartFile = File('../backend/scripts/phase03-live-cart.json');
    final cart = CartMapper.mapCartFromDto(CartDto.fromJson(jsonDecode(cartFile.readAsStringSync()) as Map<String, dynamic>));
    SharedPreferences.setMockInitialValues({'user_id': 'live-customer'});
    final storage = LocalStorage();
    await storage.init();
    await _pumpCart(tester, cart, _FixtureOrdersRepo('none', 0), storage);
    expect(find.textContaining('السعر الجديد 165.00'), findsOneWidget);
    expect(find.textContaining('الإجمالي المحدّث 175.00'), findsOneWidget);
    expect(find.text('أوافق على السعر والوحدة الحاليين'), findsOneWidget);
  }, skip: !live);

  testWidgets('CartScreen recovers the live saved order after a dropped reply', (tester) async {
    final recovery = jsonDecode(File('../backend/scripts/phase03-live-recovery.json').readAsStringSync()) as Map<String, dynamic>;
    expect(recovery['orderNumber'], isNotEmpty);
    expect(recovery['total'], isNotNull);

    SharedPreferences.setMockInitialValues({
      'user_id': 'live-customer',
      'cart_checkout_attempt_live-customer': jsonEncode({
        'userId': 'live-customer',
        'idempotencyKey': recovery['idempotencyKey'],
        'addressId': recovery['addressId'],
        'orderType': 'scheduled',
        'notes': 'ملاحظة عربية للاستعادة',
      }),
    });
    final storage = LocalStorage();
    await storage.init();
    final empty = CartMapper.mapCartFromDto(CartDto.fromJson({
      'id': 'cart-live',
      'items': [],
      'subtotal': 0,
      'deliveryFee': 0,
      'total': 0,
    }));
    await _pumpCart(
      tester,
      empty,
      _FixtureOrdersRepo(recovery['orderNumber'] as String, (recovery['total'] as num).toDouble()),
      storage,
    );
    expect(find.textContaining(recovery['orderNumber'] as String), findsOneWidget);
    expect(find.textContaining((recovery['total'] as num).toStringAsFixed(2)), findsOneWidget);
  }, skip: !live);

  testWidgets('booking detail screen renders the live quoted payload', (tester) async {
    final payload = jsonDecode(File('../backend/scripts/phase03-live-quote.json').readAsStringSync()) as Map<String, dynamic>;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(_LiveQuoteApi(payload))],
        child: MaterialApp(home: MyPrivateEventRequestDetailScreen(requestId: payload['id'] as String)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('${payload['customerPrompt']}'), findsOneWidget);
    if (payload['status'] == 'quoted') {
      expect(find.text('الموافقة على العرض'), findsOneWidget);
      expect(find.textContaining('المبلغ المعتمد'), findsNothing);
    }
  }, skip: !live);
}
