import 'package:equatable/equatable.dart';

/// Domain entity: vendor profile (أساس — Phase 5).
class VendorProfile with EquatableMixin {
  const VendorProfile({
    required this.id,
    required this.name,
    this.tradeName,
    this.email,
    this.phoneNumber,
    this.description,
    this.address,
    this.city,
    this.providerCategory,
    this.popularCookingAddOns,
    this.isActive = true,
    this.isAcceptingOrders = true,
    this.offersEventBuffet = false,
    this.eventBuffetAdminSuspended = false,
    this.registrationStatus,
    this.rejectionReason,
    this.bankName,
    this.bankAccountNumber,
    this.iban,
    this.accountHolderName,
    this.swiftCode,
  });

  final String id;
  final String name;
  final String? tradeName;
  final String? email;
  final String? phoneNumber;
  final String? description;
  final String? address;
  final String? city;
  /// home_cooking | popular_cooking | private_events | grilling
  final String? providerCategory;
  /// JSON array of {name, price} for popular_cooking add-ons (Phase 12).
  final String? popularCookingAddOns;
  final bool isActive;
  final bool isAcceptingOrders;
  final bool offersEventBuffet;
  final bool eventBuffetAdminSuspended;

  bool get canManageEventOffers => registrationStatus == 'approved' &&
      (providerCategory == 'private_events' ||
        (providerCategory == 'home_cooking' && isActive && offersEventBuffet && !eventBuffetAdminSuspended));
  /// pending | approved | rejected — من الباك اند (Phase 7).
  final String? registrationStatus;
  /// سبب الرفض من الباك اند إن وُجد (Phase 17).
  final String? rejectionReason;
  final String? bankName;
  final String? bankAccountNumber;
  final String? iban;
  final String? accountHolderName;
  final String? swiftCode;

  @override
  List<Object?> get props => [
        id,
        name,
        tradeName,
        email,
        phoneNumber,
        description,
        address,
        city,
        providerCategory,
        popularCookingAddOns,
        isActive,
        isAcceptingOrders,
        offersEventBuffet,
        eventBuffetAdminSuspended,
        registrationStatus,
        rejectionReason,
        bankName,
        bankAccountNumber,
        iban,
        accountHolderName,
        swiftCode,
      ];
}
