/// منسّق العملة المعتمد في التطبيق.
class Formatters {
  Formatters._();

  /// يظهر الهللات عند وجودها، مثل 90.50 ر.س، ويُبقي الرقم الصحيح بلا كسور.
  static String currency(num? value, [String symbol = 'ر.س']) {
    if (value == null) return '0 $symbol';
    return '${value.toStringAsFixed(value.truncateToDouble() == value ? 0 : 2)} $symbol';
  }

  static String offerPrice(num? priceHalalas, String? unit) {
    if (priceHalalas == null) return '';
    final amount = currency(priceHalalas / 100);
    if (unit == null || unit.trim().isEmpty) return amount;
    return '$amount · $unit';
  }

  static num? packageReviewTotal(num? priceHalalas, String? unit, int guests) {
    if (priceHalalas == null) return null;
    final amount = priceHalalas / 100;
    if (unit == 'شخص') return amount * guests;
    return amount;
  }

  static String bookingTermsSummary({
    String? offerTerms,
    Object? quotedAmount,
    String? offerUnit,
    String? status,
    String? priceMode,
  }) {
    final terms = (offerTerms ?? '').trim();
    if (status == 'quoted' && priceMode == 'quote') {
      final cleaned = terms.replaceAll(RegExp(r'\s*·\s*المبلغ المعتمد[^·]*'), '').trim();
      return cleaned.isEmpty ? '—' : cleaned;
    }
    if (quotedAmount == null || '$quotedAmount'.trim().isEmpty) {
      return terms.isEmpty ? '—' : terms;
    }
    final amount = quotedAmount is num ? quotedAmount : num.tryParse('$quotedAmount');
    final adoptedAmount = amount ?? quotedAmount;
    final adopted = offerUnit == 'باقة'
        ? 'المبلغ المعتمد $adoptedAmount إجمالي الباقة'
        : 'المبلغ المعتمد $adoptedAmount';
    if (terms.contains('المبلغ المعتمد')) return terms;
    if (terms.isEmpty) return adopted;
    return '$terms · $adopted';
  }
}
