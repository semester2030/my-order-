import 'package:flutter_test/flutter_test.dart';
import 'package:vendor_app/core/utils/formatters.dart';

void main() {
  test('Arabic and western prices parse, invalid stays empty', () {
    expect(Formatters.parseNumber('٤٥٫٥٠'), 45.5);
    expect(Formatters.parseNumber('45,50'), 45.5);
    expect(Formatters.parseNumber('90.50'), 90.5);
    expect(Formatters.parseNumber('سعر'), isNull);
    expect(Formatters.parseNumber(''), isNull);
    expect(Formatters.currency(90.5), '90.50 ر.س');
    expect(
      Formatters.pricingModeLabel('90.50', '1500'),
      contains('السعر الإجمالي يتقدم'),
    );
    expect(Formatters.optionalPrice(''), isNull);
    expect(Formatters.optionalPrice('٩٠٫٥٠'), isNull);
    expect(Formatters.optionalPrice('سعر'), 'أدخل سعراً صالحاً');
    expect(
      Formatters.pricingModeLabel('سعر', ''),
      contains('صحّح السعر'),
    );
    expect(
      Formatters.bookingTermsSummary(
        offerTerms: '90.5 للشخص · 1500 إجمالي',
        quotedAmount: 1500,
        offerUnit: 'باقة',
      ),
      contains('المبلغ المعتمد 1500 إجمالي الباقة'),
    );
  });
}
