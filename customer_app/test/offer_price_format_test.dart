import 'package:customer_app/core/utils/formatters.dart';
import 'package:customer_app/modules/vendors/data/models/vendor_dto.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('currency keeps halalas and booking total matches 90.50 for 8 guests', () {
    expect(Formatters.currency(90.5), '90.50 ر.س');
    expect(Formatters.offerPrice(9050, 'شخص'), '90.50 ر.س · شخص');
    expect(Formatters.offerPrice(150000, 'باقة'), '1500 ر.س · باقة');
    expect(Formatters.packageReviewTotal(9050, 'شخص', 8), 724);
    expect(Formatters.packageReviewTotal(150000, 'باقة', 10), 1500);
  });

  test('empty add-on list stays empty and a missing list stays unset', () {
    Map<String, dynamic> base() => {
          'id': 'v1',
          'name': 'مطبخ',
          'rating': 0,
          'rating_count': 0,
          'type': 'home',
          'address': 'حي',
          'phone_number': '',
          'is_active': true,
          'is_accepting_orders': true,
        };

    expect(VendorDto.fromJson(base()).popularCookingAddOns, isNull);
    expect(
      VendorDto.fromJson({...base(), 'popular_cooking_add_ons': []}).popularCookingAddOns,
      isEmpty,
    );
    expect(
      VendorDto.fromJson({
        ...base(),
        'popularCookingAddOns': [
          {'name': 'جريش', 'price': 45.5},
        ],
      }).popularCookingAddOns?.single.price,
      45.5,
    );
  });
}
