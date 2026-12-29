import { Vendor } from './entities/vendor.entity';
import { toPublicMenuItem } from '../menu/menu-item.presenter';

const PRIVATE_KEYS = [
  'email',
  'ownerName',
  'ownerPhone',
  'ownerEmail',
  'ownerIdNumber',
  'ownerIdImage',
  'ownerNationality',
  'ownerAddress',
  'bankName',
  'bankAccountNumber',
  'iban',
  'accountHolderName',
  'bankStatement',
  'swiftCode',
  'commercialRegistrationNumber',
  'commercialRegistrationIssueDate',
  'commercialRegistrationExpiryDate',
  'commercialRegistrationImage',
  'commercialRegistrationStatus',
  'staff',
  'orders',
  'certificates',
  'approvedBy',
  'rejectionReason',
  'legalAcceptedAt',
  'legalDocumentVersion',
  'menuOfferingTermsAcceptedAt',
  'menuOfferingTermsVersion',
  'eventBuffetAdminReason',
  'eventBuffetAdminActorId',
  'eventBuffetAdminActorName',
  'eventBuffetAdminAt',
  'fcmToken',
  'deviceToken',
];

export function publicContactPhone(raw: string | null | undefined): string {
  const value = String(raw || '').trim();
  if (!value || value.includes('@')) return '';
  return value;
}

export function toPublicVendor(vendor: Vendor) {
  const addOns = Array.isArray(vendor.popularCookingAddOns) ? vendor.popularCookingAddOns : null;
  const menuItems = Array.isArray(vendor.menuItems)
    ? vendor.menuItems.filter((item) => item.isAvailable).map((item) => toPublicMenuItem(item))
    : undefined;
  const phone = publicContactPhone(vendor.phoneNumber);

  return {
    id: vendor.id,
    name: vendor.name,
    tradeName: vendor.tradeName,
    type: vendor.type,
    description: vendor.description,
    phoneNumber: phone,
    phone_number: phone,
    website: vendor.website,
    latitude: vendor.latitude,
    longitude: vendor.longitude,
    address: vendor.address,
    city: vendor.city,
    district: vendor.district,
    postalCode: vendor.postalCode,
    deliveryZones: vendor.deliveryZones,
    deliveryFee: vendor.deliveryFee,
    deliveryRadius: vendor.deliveryRadius,
    estimatedDeliveryTime: vendor.estimatedDeliveryTime,
    logo: vendor.logo,
    cover: vendor.cover,
    restaurantImages: vendor.restaurantImages,
    restaurantVideo: vendor.restaurantVideo,
    workingHours: vendor.workingHours,
    registrationStatus: vendor.registrationStatus,
    isActive: vendor.isActive,
    is_active: vendor.isActive,
    isAcceptingOrders: vendor.isAcceptingOrders,
    is_accepting_orders: vendor.isAcceptingOrders,
    providerCategory: vendor.providerCategory,
    provider_category: vendor.providerCategory,
    offersEventBuffet: vendor.offersEventBuffet,
    kitchenSlug: vendor.kitchenSlug,
    minPreparationMinutes: vendor.minPreparationMinutes,
    popularCookingAddOns: addOns,
    popular_cooking_add_ons: addOns,
    rating: vendor.rating,
    ratingCount: vendor.ratingCount,
    rating_count: vendor.ratingCount,
    createdAt: vendor.createdAt,
    updatedAt: vendor.updatedAt,
    ...(menuItems ? { menuItems } : {}),
  };
}

export function publicVendorLeaksPrivateData(payload: unknown): string[] {
  const found: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const next = path ? `${path}.${key}` : key;
      if (PRIVATE_KEYS.includes(key) && nested != null && nested !== '') found.push(next);
      if ((key === 'phoneNumber' || key === 'phone_number') && typeof nested === 'string' && nested.includes('@')) {
        found.push(next);
      }
      walk(nested, next);
    }
  };
  walk(payload, '');
  return found;
}
