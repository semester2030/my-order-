/// Formatters for Vendor App (dates, numbers, etc.).
class Formatters {
  Formatters._();

  /// Format a date for display (e.g. dd/MM/yyyy).
  static String date(DateTime? date) {
    if (date == null) return '';
    return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
  }

  /// Format a time for display (e.g. HH:mm).
  static String time(DateTime? date) {
    if (date == null) return '';
    return '${date.hour.toString().padLeft(2, '0')}:${date.minute.toString().padLeft(2, '0')}';
  }

  /// Format currency (e.g. ١٢٣ ر.س).
  static String currency(num? value, [String symbol = 'ر.س']) {
    if (value == null) return '0 $symbol';
    return '${value.toStringAsFixed(value.truncateToDouble() == value ? 0 : 2)} $symbol';
  }

  /// يقبل الأرقام العربية والغربية والفاصلة العشرية العربية.
  static double? parseNumber(String? raw) {
    if (raw == null) return null;
    var value = raw.trim();
    if (value.isEmpty) return null;
    const eastern = '٠١٢٣٤٥٦٧٨٩';
    const persian = '۰۱۲۳۴۵۶۷۸۹';
    for (var i = 0; i < 10; i += 1) {
      value = value.replaceAll(eastern[i], '$i').replaceAll(persian[i], '$i');
    }
    value = value.replaceAll('٫', '.').replaceAll('،', '.').replaceAll(',', '.');
    return double.tryParse(value);
  }

  static bool hasUnparsedPrice(String? raw) {
    if (raw == null || raw.trim().isEmpty) return false;
    return parseNumber(raw) == null;
  }

  /// الحقل الفارغ اختياري. القيمة المكتوبة يجب أن تتحول إلى سعر.
  static String? optionalPrice(String? value) {
    if (value == null || value.trim().isEmpty) return null;
    final parsed = parseNumber(value);
    if (parsed == null || parsed < 0) return 'أدخل سعراً صالحاً';
    return null;
  }

  static String pricingModeLabel(String? pricePerPerson, String? priceTotal) {
    if (hasUnparsedPrice(priceTotal) || hasUnparsedPrice(pricePerPerson)) {
      return 'نمط التسعير عند الحفظ: صحّح السعر قبل الحفظ.';
    }
    final total = parseNumber(priceTotal);
    final person = parseNumber(pricePerPerson);
    if (total != null) {
      if (person != null) {
        return 'نمط التسعير عند الحفظ: باقة بسعر إجمالي. السعر الإجمالي يتقدم على سعر الشخص.';
      }
      return 'نمط التسعير عند الحفظ: باقة بسعر إجمالي.';
    }
    if (person != null) return 'نمط التسعير عند الحفظ: سعر للشخص.';
    return 'نمط التسعير عند الحفظ: بلا سعر معلن، ويُطلب عرض سعر.';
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

  /// Truncate string with ellipsis.
  static String truncate(String? text, int maxLength) {
    if (text == null) return '';
    if (text.length <= maxLength) return text;
    return '${text.substring(0, maxLength)}...';
  }
}
