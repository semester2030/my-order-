import 'package:equatable/equatable.dart';
import '../../../feed/domain/entities/feed_item.dart';

class CartItem extends Equatable {
  final String id;
  final String menuItemId;
  final MenuItem menuItem;
  final int quantity;
  final double price; // Price at time of adding
  final String? saleUnit;
  final double? livePrice;
  final String? liveSaleUnit;
  final bool available;
  final bool priceChanged;
  final bool unitChanged;
  final bool needsReview;

  const CartItem({
    required this.id,
    required this.menuItemId,
    required this.menuItem,
    required this.quantity,
    required this.price,
    this.saleUnit,
    this.livePrice,
    this.liveSaleUnit,
    this.available = true,
    this.priceChanged = false,
    this.unitChanged = false,
    this.needsReview = false,
  });

  double get subtotal => price * quantity;

  @override
  List<Object?> get props => [
        id,
        menuItemId,
        menuItem,
        quantity,
        price,
        saleUnit,
        livePrice,
        liveSaleUnit,
        available,
        priceChanged,
        unitChanged,
        needsReview,
      ];
}
