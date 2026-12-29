import '../../domain/repositories/cart_repo.dart';
import '../../domain/entities/cart.dart';
import '../datasources/cart_remote_ds.dart';
import '../mappers/cart_mapper.dart';

class CartRepositoryImpl implements CartRepository {
  final CartRemoteDataSource remoteDataSource;

  CartRepositoryImpl({required this.remoteDataSource});

  @override
  Future<Cart> getCart() async {
    final dto = await remoteDataSource.getCart();
    return CartMapper.mapCartFromDto(dto);
  }

  @override
  Future<Cart> addToCart(String menuItemId, int quantity, {String? idempotencyKey}) async {
    final dto = await remoteDataSource.addToCart(
      menuItemId,
      quantity,
      idempotencyKey: idempotencyKey,
    );
    return CartMapper.mapCartFromDto(dto);
  }

  @override
  Future<Cart> acceptCartChanges(Cart cart) async {
    final dto = await remoteDataSource.acceptCartChanges(
      reviewFingerprint: cart.reviewFingerprint,
      items: cart.items
          .map((item) => {
                'id': item.id,
                'quantity': item.quantity,
                'livePrice': item.livePrice,
                'liveSaleUnit': item.liveSaleUnit,
              })
          .toList(),
      reviewDeliveryFee: cart.deliveryFee,
      reviewTotal: cart.reviewTotal,
    );
    return CartMapper.mapCartFromDto(dto);
  }

  @override
  Future<Cart> updateCartItem(String itemId, int quantity) async {
    final dto = await remoteDataSource.updateCartItem(itemId, quantity);
    return CartMapper.mapCartFromDto(dto);
  }

  @override
  Future<Cart> removeCartItem(String itemId) async {
    final dto = await remoteDataSource.removeCartItem(itemId);
    return CartMapper.mapCartFromDto(dto);
  }

  @override
  Future<void> clearCart() async {
    await remoteDataSource.clearCart();
  }
}
