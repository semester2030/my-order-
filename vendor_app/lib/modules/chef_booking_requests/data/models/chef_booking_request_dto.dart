/// DTO لطلب حجز طبّاخ (ذبائح / شواء) — متوافق مع استجابة `event_requests` من الباك اند.
class ChefBookingRequestDto {
  const ChefBookingRequestDto({
    required this.id,
    required this.requestType,
    required this.scheduledDate,
    required this.scheduledTime,
    this.mealSlot,
    required this.guestsCount,
    required this.status,
    this.respondBy,
    this.notes,
    this.user,
    this.address,
    this.addOns,
    this.dishIds,
    this.offerId,
    this.offerTitle,
    this.offerUnit,
    this.quotedAmount,
    this.quoteNotes,
    this.completionCertificateCode,
    this.paymentMethod,
    this.paymentReference,
    this.cashPaidDeclaredAt,
  });

  final String id;
  final String requestType;
  final String scheduledDate;
  final String scheduledTime;
  final String? mealSlot;
  final int guestsCount;
  final String status;
  final String? respondBy;
  final String? notes;
  final ChefBookingUserDto? user;
  final ChefBookingAddressDto? address;
  final List<Map<String, dynamic>>? addOns;
  final List<String>? dishIds;
  final String? offerId;
  final String? offerTitle;
  final String? offerUnit;
  final String? quotedAmount;
  final String? quoteNotes;
  final String? completionCertificateCode;
  final String? paymentMethod;
  final String? paymentReference;
  final String? cashPaidDeclaredAt;

  static String _normStatus(dynamic v) {
    final s = (v ?? 'pending').toString().trim().toLowerCase();
    return s.isEmpty ? 'pending' : s;
  }

  static String? _parseQuotedAmount(dynamic raw) {
    if (raw == null) return null;
    if (raw is num) return raw.toString();
    final s = raw.toString().trim();
    return s.isEmpty ? null : s;
  }

  static int _parseGuestsCount(dynamic raw) {
    if (raw is int) return raw;
    if (raw is num) return raw.round();
    return int.tryParse(raw?.toString() ?? '') ?? 1;
  }

  factory ChefBookingRequestDto.fromJson(Map<String, dynamic> json) {
    List<Map<String, dynamic>>? addOnsList;
    final rawAdd = json['addOns'] ?? json['add_ons'];
    if (rawAdd is List) {
      addOnsList = rawAdd
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }

    return ChefBookingRequestDto(
      id: json['id']?.toString() ?? '',
      requestType: json['requestType'] as String? ?? json['request_type'] as String? ?? '',
      scheduledDate:
          json['scheduledDate'] as String? ?? json['scheduled_date'] as String? ?? '',
      scheduledTime:
          json['scheduledTime'] as String? ?? json['scheduled_time'] as String? ?? '',
      mealSlot: json['mealSlot'] as String? ?? json['meal_slot'] as String?,
      guestsCount: _parseGuestsCount(json['guestsCount'] ?? json['guests_count']),
      status: _normStatus(json['status']),
      respondBy: json['respondBy'] as String? ?? json['respond_by'] as String?,
      notes: json['notes'] as String?,
      user: json['user'] != null
          ? ChefBookingUserDto.fromJson(json['user'] as Map<String, dynamic>)
          : null,
      address: json['address'] != null
          ? ChefBookingAddressDto.fromJson(json['address'] as Map<String, dynamic>)
          : null,
      addOns: addOnsList,
      dishIds: ((json['dishIds'] ?? json['dish_ids']) is List)
          ? ((json['dishIds'] ?? json['dish_ids']) as List).map((e) => e.toString()).toList()
          : null,
      offerId: json['offerId'] as String? ?? json['offer_id'] as String?,
      offerTitle: json['offerTitle'] as String? ?? json['offer_title'] as String?,
      offerUnit: json['offerUnit'] as String? ?? json['offer_unit'] as String?,
      quotedAmount: _parseQuotedAmount(json['quotedAmount'] ?? json['quoted_amount']),
      quoteNotes: json['quoteNotes'] as String? ?? json['quote_notes'] as String?,
      completionCertificateCode: json['completionCertificateCode'] as String? ??
          json['completion_certificate_code'] as String?,
      paymentMethod: json['paymentMethod'] as String? ?? json['payment_method'] as String?,
      paymentReference: json['paymentReference']?.toString() ?? json['payment_reference']?.toString(),
      cashPaidDeclaredAt: json['cashPaidDeclaredAt']?.toString() ?? json['cash_paid_declared_at']?.toString(),
    );
  }
}

class ChefBookingUserDto {
  const ChefBookingUserDto({this.name, this.phone});

  final String? name;
  final String? phone;

  factory ChefBookingUserDto.fromJson(Map<String, dynamic> json) {
    return ChefBookingUserDto(
      name: json['name'] as String?,
      phone: json['phone'] as String?,
    );
  }
}

class ChefBookingAddressDto {
  const ChefBookingAddressDto({
    this.streetAddress,
    this.city,
    this.district,
  });

  final String? streetAddress;
  final String? city;
  final String? district;

  factory ChefBookingAddressDto.fromJson(Map<String, dynamic> json) {
    return ChefBookingAddressDto(
      streetAddress: json['streetAddress'] as String? ?? json['street_address'] as String?,
      city: json['city'] as String?,
      district: json['district'] as String?,
    );
  }
}
