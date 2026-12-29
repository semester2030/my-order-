import { toPublicVendor, publicVendorLeaksPrivateData, publicContactPhone } from './public-vendor.presenter';
import { Vendor, VendorType } from './entities/vendor.entity';
import { VendorStatus } from './enums';

function syntheticVendor(): Vendor {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'مطبخ اصطناعي',
    tradeName: 'اسم تجاري اصطناعي',
    type: VendorType.PREMIUM_CASUAL,
    description: 'وصف ظاهر',
    email: 'owner-synth@example.test',
    phoneNumber: '0500000000',
    website: null,
    commercialRegistrationNumber: 'CR-SYNTH-1',
    commercialRegistrationIssueDate: null,
    commercialRegistrationExpiryDate: null,
    commercialRegistrationImage: '/uploads/synth-cr.png',
    commercialRegistrationStatus: 'pending',
    latitude: 24.7,
    longitude: 46.7,
    address: 'حي الاختبار',
    city: 'الرياض',
    district: null,
    postalCode: null,
    deliveryZones: null,
    deliveryFee: 0,
    deliveryRadius: 10,
    estimatedDeliveryTime: 30,
    ownerName: 'مالك اصطناعي',
    ownerPhone: '0500000001',
    ownerEmail: 'private-owner@example.test',
    ownerIdNumber: '1000000000',
    ownerIdImage: '/uploads/synth-id.png',
    ownerNationality: 'SA',
    ownerAddress: 'عنوان خاص',
    bankName: 'بنك اصطناعي',
    bankAccountNumber: 'SYNTH-ACC',
    iban: 'SA0000000000000000000000',
    accountHolderName: 'حامل اصطناعي',
    bankStatement: '/uploads/synth-bank.pdf',
    swiftCode: 'SYNTHSA',
    logo: null,
    cover: null,
    restaurantImages: null,
    restaurantVideo: null,
    workingHours: null,
    registrationStatus: VendorStatus.APPROVED,
    isActive: true,
    isAcceptingOrders: true,
    providerCategory: 'popular_cooking',
    offersEventBuffet: false,
    eventBuffetAdminSuspended: false,
    eventBuffetAdminReason: 'سبب داخلي',
    eventBuffetAdminActorId: 'admin-synth',
    eventBuffetAdminActorName: 'مشرف',
    eventBuffetAdminAt: new Date(),
    kitchenSlug: 'synth-kitchen',
    minPreparationMinutes: null,
    popularCookingAddOns: [
      { name: 'جريش', price: 40 },
      { name: 'قرصان', price: 55 },
    ],
    rating: 4.5,
    ratingCount: 3,
    approvedAt: new Date(),
    approvedBy: 'admin-synth',
    rejectionReason: null,
    legalAcceptedAt: new Date(),
    legalDocumentVersion: 'v1',
    menuOfferingTermsAcceptedAt: new Date(),
    menuOfferingTermsVersion: 'v1',
    createdAt: new Date(),
    updatedAt: new Date(),
    menuItems: [],
    orders: [],
    certificates: [
      {
        id: 'cert-synth',
        certificateNumber: 'CERT-SYNTH',
        certificateImage: '/uploads/synth-cert.png',
      },
    ],
    staff: [
      {
        id: 'staff-synth',
        userId: 'user-synth',
        role: 'manager',
        permissions: ['orders'],
        fcmToken: 'synth-fcm-token',
      },
    ],
  } as unknown as Vendor;
}

describe('public vendor presenter', () => {
  it('keeps customer display fields and drops owner, bank, staff, and device tokens', () => {
    const presented = toPublicVendor(syntheticVendor());
    expect(presented.name).toBe('مطبخ اصطناعي');
    expect(presented.phone_number).toBe('0500000000');
    expect(presented.provider_category).toBe('popular_cooking');
    expect(presented.popular_cooking_add_ons).toEqual([
      { name: 'جريش', price: 40 },
      { name: 'قرصان', price: 55 },
    ]);
    expect(presented).not.toHaveProperty('email');
    expect(presented).not.toHaveProperty('ownerEmail');
    expect(presented).not.toHaveProperty('iban');
    expect(presented).not.toHaveProperty('staff');
    expect(publicVendorLeaksPrivateData(presented)).toEqual([]);
    expect(JSON.stringify(presented)).not.toContain('synth-fcm-token');
    expect(JSON.stringify(presented)).not.toContain('SA0000000000000000000000');
    expect(JSON.stringify(presented)).not.toContain('private-owner@example.test');
  });

  it('hides a registration email stored in the phone field and keeps a real contact number', () => {
    const withPhone = toPublicVendor(syntheticVendor());
    expect(withPhone.phoneNumber).toBe('0500000000');
    expect(withPhone.phone_number).toBe('0500000000');

    const emailAsPhone = syntheticVendor();
    emailAsPhone.phoneNumber = 'owner-synth@example.test';
    const hidden = toPublicVendor(emailAsPhone);
    expect(hidden.phoneNumber).toBe('');
    expect(hidden.phone_number).toBe('');
    expect(JSON.stringify(hidden)).not.toContain('owner-synth@example.test');
    expect(publicContactPhone('')).toBe('');
  });

  it('keeps an emptied add-on list distinct from a list that was never set', () => {
    const cleared = syntheticVendor();
    cleared.popularCookingAddOns = [];
    expect(toPublicVendor(cleared).popular_cooking_add_ons).toEqual([]);
    const unset = syntheticVendor();
    unset.popularCookingAddOns = null;
    expect(toPublicVendor(unset).popular_cooking_add_ons).toBeNull();
  });
});
