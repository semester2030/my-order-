export type OfferKind = 'sale' | 'booking' | 'showcase';

export const CIRCLE_TEMPLATES: Record<string, { key: string; nameAr: string }[]> = {
  home_cooking: [
    { key: 'mains', nameAr: 'الرئيسية' },
    { key: 'starters', nameAr: 'المقبلات' },
    { key: 'sweets', nameAr: 'الحلويات' },
    { key: 'services', nameAr: 'خدمات' },
    { key: 'works', nameAr: 'من أعمال المطبخ' },
  ],
  popular_cooking: [
    { key: 'cooking_options', nameAr: 'خيارات الطبخ' },
    { key: 'rice', nameAr: 'الأرز' },
    { key: 'sides', nameAr: 'الأطباق الجانبية' },
    { key: 'works', nameAr: 'من أعمال المطبخ' },
  ],
  grilling: [
    { key: 'packages', nameAr: 'باقات الشواء' },
    { key: 'grills', nameAr: 'المشويات' },
    { key: 'extras', nameAr: 'الإضافات' },
    { key: 'works', nameAr: 'من أعمال المطبخ' },
  ],
  private_events: [
    { key: 'buffets', nameAr: 'البوفيهات' },
    { key: 'hospitality', nameAr: 'الضيافة' },
    { key: 'event_extras', nameAr: 'إضافات المناسبة' },
    { key: 'works', nameAr: 'من أعمال المطبخ' },
  ],
};

export function experienceAllowList(raw = process.env.KITCHEN_EXPERIENCE_VENDOR_IDS): string[] {
  return String(raw || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function testAllowList(env: NodeJS.ProcessEnv): string[] {
  if (env !== process.env || env.NODE_ENV === 'production') return [];
  try {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const file = env.KITCHEN_EXPERIENCE_TEST_ALLOWLIST
      || path.join(process.cwd(), '.kitchen-experience-test-allowlist');
    if (!fs.existsSync(file)) return [];
    return experienceAllowList(fs.readFileSync(file, 'utf8').replace(/\n/g, ','));
  } catch {
    return [];
  }
}

export function supportsKitchenScene(category: string | null): boolean {
  return Object.prototype.hasOwnProperty.call(CIRCLE_TEMPLATES, category || '');
}

// الصفوف القديمة بلا فئة أو نوع تجاري تظهر ضمن أعمال المطبخ حتى يصنّفها المقدم.
export function sceneClassification(
  category: string | null,
  item: { circleKey: string | null; offerKind: string | null },
): { circleKey: string; offerKind: OfferKind; isLegacyUnclassified: boolean } {
  const kind = item.offerKind === 'sale' || item.offerKind === 'booking'
    ? item.offerKind
    : 'showcase';
  const template = supportsKitchenScene(category) ? CIRCLE_TEMPLATES[category as string] : [];
  const primary = template.find((circle) => circle.key !== 'buffets' && defaultOfferKind(circle.key) === kind);
  return {
    circleKey: item.circleKey || primary?.key || (kind === 'sale' && category === 'private_events' ? 'event_extras' : 'works'),
    offerKind: kind,
    isLegacyUnclassified: !item.circleKey || !item.offerKind,
  };
}

export function kitchenExperienceMode(env: NodeJS.ProcessEnv = process.env): 'off' | 'pilot' | 'all' | 'legacy' | 'unknown' {
  const raw = String(env.KITCHEN_EXPERIENCE_MODE || '').trim().toLowerCase();
  if (!raw) return 'legacy';
  if (raw === 'off' || raw === 'pilot' || raw === 'all') return raw;
  return 'unknown';
}

export function isKitchenExperienceEnabled(
  vendorId: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const mode = kitchenExperienceMode(env);
  if (mode === 'off' || mode === 'unknown') return false;
  if (mode === 'all') return env.KITCHEN_EXPERIENCE_ENABLED === 'true';
  // legacy يحافظ على سلوك Fix03: التفعيل الصريح وقائمة المطابخ. الغياب لا يفتح الجميع.
  if (env.KITCHEN_EXPERIENCE_ENABLED !== 'true') return false;
  if (mode === 'pilot' || mode === 'legacy') {
    return [...experienceAllowList(env.KITCHEN_EXPERIENCE_VENDOR_IDS), ...testAllowList(env)].includes(vendorId);
  }
  return false;
}

export function saleEligible(input: {
  vendorId: string;
  providerCategory: string | null;
  offerKind: string | null;
  price: number | string | null;
  isAvailable: boolean;
  env?: NodeJS.ProcessEnv;
}): boolean {
  if (!input.isAvailable) return false;
  if (input.price === null || input.price === undefined || input.price === '') return false;
  if (isKitchenExperienceEnabled(input.vendorId, input.env)) {
    return input.offerKind === 'sale';
  }
  if (input.providerCategory === 'home_cooking') {
    return false;
  }
  return input.offerKind !== 'showcase' && input.offerKind !== 'booking';
}

export function eventOfferCircle(serviceType: string | null | undefined): string {
  if (serviceType === 'buffet') return 'buffets';
  if (serviceType === 'staff') return 'event_extras';
  return 'hospitality';
}

export function defaultOfferKind(circleKey: string | null | undefined): 'sale' | 'booking' | 'showcase' {
  if (circleKey === 'works') return 'showcase';
  if (
    circleKey === 'services' ||
    circleKey === 'packages' ||
    circleKey === 'cooking_options' ||
    circleKey === 'buffets' ||
    circleKey === 'hospitality' ||
    circleKey === 'event_extras'
  ) {
    return 'booking';
  }
  return 'sale';
}

export function sceneAction(input: {
  vendorId: string;
  providerCategory: string | null;
  offerKind: string | null;
  price: number | string | null;
  isAvailable: boolean;
  env?: NodeJS.ProcessEnv;
}): {
  action: 'add_to_cart' | 'book' | 'request_quote' | 'view_work' | 'none';
  label: string;
} {
  if (saleEligible(input)) return { action: 'add_to_cart', label: 'أضف للسلة' };
  if (input.offerKind === 'sale') {
    return { action: 'none', label: input.isAvailable ? 'غير متاح للبيع' : 'نفد' };
  }
  return customerAction(input.offerKind, input.providerCategory);
}

export function customerAction(offerKind: string | null, providerCategory: string | null): {
  action: 'add_to_cart' | 'book' | 'request_quote' | 'view_work' | 'none';
  label: string;
} {
  if (offerKind === 'sale') return { action: 'add_to_cart', label: 'أضف للسلة' };
  if (offerKind === 'showcase') return { action: 'view_work', label: 'شاهد أعمال المطبخ' };
  if (offerKind === 'booking') {
    if (providerCategory === 'home_cooking' || providerCategory === 'private_events') {
      return { action: 'request_quote', label: 'اطلب عرض سعر' };
    }
    return { action: 'book', label: 'احجز' };
  }
  return { action: 'none', label: '' };
}

export function toHalalas(price: number | string | null): number | null {
  if (price === null || price === undefined || price === '') return null;
  const n = typeof price === 'number' ? price : parseFloat(String(price));
  if (Number.isNaN(n)) return null;
  return Math.round(n * 100);
}

export function viewQualifies(input: {
  playedMs: number;
  visible: boolean;
  preload: boolean;
  background: boolean;
}): boolean {
  if (input.preload || input.background || !input.visible) return false;
  return input.playedMs >= 2000;
}

export function recommendAddon<T extends { id: string; circleKey: string | null; offerKind: string | null; isAvailable: boolean }>(
  cartItemIds: string[],
  items: T[],
): T | null {
  const inCart = new Set(cartItemIds);
  const hasMain = items.some((item) => inCart.has(item.id) && item.circleKey === 'mains');
  if (!hasMain) return null;
  return (
    items.find(
      (item) =>
        item.circleKey === 'starters' &&
        item.offerKind === 'sale' &&
        item.isAvailable &&
        !inCart.has(item.id),
    ) || null
  );
}
