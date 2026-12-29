import {
  customerAction,
  defaultOfferKind,
  eventOfferCircle,
  sceneAction,
  isKitchenExperienceEnabled,
  recommendAddon,
  saleEligible,
  toHalalas,
  viewQualifies,
} from './kitchen-experience.policy';

describe('kitchen experience policy', () => {
  const env = {
    KITCHEN_EXPERIENCE_ENABLED: 'true',
    KITCHEN_EXPERIENCE_VENDOR_IDS: 'kitchen-a',
  };

  it('keeps the experience off unless the flag and vendor id match', () => {
    expect(isKitchenExperienceEnabled('kitchen-a', { KITCHEN_EXPERIENCE_ENABLED: 'false' })).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-b', env)).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-a', env)).toBe(true);
  });

  it('does not enable everyone when the mode is missing, unknown, or off', () => {
    expect(isKitchenExperienceEnabled('kitchen-a', {})).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-z', { KITCHEN_EXPERIENCE_MODE: 'all' })).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-z', { KITCHEN_EXPERIENCE_MODE: 'all', KITCHEN_EXPERIENCE_ENABLED: 'true' })).toBe(true);
    expect(isKitchenExperienceEnabled('kitchen-z', { KITCHEN_EXPERIENCE_MODE: 'pilot', KITCHEN_EXPERIENCE_ENABLED: 'true', KITCHEN_EXPERIENCE_VENDOR_IDS: 'kitchen-a' })).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-a', { KITCHEN_EXPERIENCE_MODE: 'off', KITCHEN_EXPERIENCE_ENABLED: 'true', KITCHEN_EXPERIENCE_VENDOR_IDS: 'kitchen-a' })).toBe(false);
    expect(isKitchenExperienceEnabled('kitchen-a', { KITCHEN_EXPERIENCE_MODE: 'maybe', KITCHEN_EXPERIENCE_ENABLED: 'true' })).toBe(false);
  });

  it('allows a priced home-cooking sale only for the enabled kitchen', () => {
    expect(
      saleEligible({
        vendorId: 'kitchen-a',
        providerCategory: 'home_cooking',
        offerKind: 'sale',
        price: 140,
        isAvailable: true,
        env,
      }),
    ).toBe(true);
    expect(
      saleEligible({
        vendorId: 'kitchen-b',
        providerCategory: 'home_cooking',
        offerKind: 'sale',
        price: 140,
        isAvailable: true,
        env,
      }),
    ).toBe(false);
    expect(
      saleEligible({
        vendorId: 'kitchen-a',
        providerCategory: 'home_cooking',
        offerKind: null,
        price: 140,
        isAvailable: true,
        env,
      }),
    ).toBe(false);
  });

  it('does not offer add-to-cart for a sale row that is not sale-eligible', () => {
    expect(
      sceneAction({
        vendorId: 'kitchen-a',
        providerCategory: 'home_cooking',
        offerKind: 'sale',
        price: 140,
        isAvailable: false,
        env,
      }).action,
    ).toBe('none');
    expect(
      sceneAction({
        vendorId: 'kitchen-a',
        providerCategory: 'home_cooking',
        offerKind: null,
        price: 140,
        isAvailable: true,
        env,
      }).action,
    ).toBe('none');
  });

  it('allows priced sale rows for enabled non-home kitchens and maps event circles', () => {
    expect(
      saleEligible({
        vendorId: 'kitchen-a',
        providerCategory: 'grilling',
        offerKind: 'sale',
        price: 90,
        isAvailable: true,
        env,
      }),
    ).toBe(true);
    expect(
      saleEligible({
        vendorId: 'kitchen-a',
        providerCategory: 'popular_cooking',
        offerKind: 'booking',
        price: 90,
        isAvailable: true,
        env,
      }),
    ).toBe(false);
    expect(defaultOfferKind('packages')).toBe('booking');
    expect(defaultOfferKind('works')).toBe('showcase');
    expect(eventOfferCircle('staff')).toBe('event_extras');
    expect(eventOfferCircle('desserts')).toBe('hospitality');
  });

  it('does not treat a priced circle name as a sale by itself', () => {
    expect(customerAction('booking', 'home_cooking').label).toBe('اطلب عرض سعر');
    expect(customerAction('showcase', 'home_cooking').label).toBe('شاهد أعمال المطبخ');
    expect(customerAction('sale', 'home_cooking').label).toBe('أضف للسلة');
  });

  it('suggests an available starter after a main is in the cart and stops when it sells out', () => {
    const items = [
      { id: 'kabsa', circleKey: 'mains', offerKind: 'sale', isAvailable: true },
      { id: 'fattoush', circleKey: 'starters', offerKind: 'sale', isAvailable: true },
    ];
    expect(recommendAddon(['kabsa'], items)?.id).toBe('fattoush');
    expect(recommendAddon(['kabsa', 'fattoush'], items)).toBeNull();
    items[1].isAvailable = false;
    expect(recommendAddon(['kabsa'], items)).toBeNull();
  });

  it('counts money in halalas and qualifies a view only after visible playback', () => {
    expect(toHalalas(140)).toBe(14000);
    expect(toHalalas(18.5)).toBe(1850);
    expect(viewQualifies({ playedMs: 500, visible: true, preload: false, background: false })).toBe(false);
    expect(viewQualifies({ playedMs: 2500, visible: true, preload: true, background: false })).toBe(false);
    expect(viewQualifies({ playedMs: 2500, visible: true, preload: false, background: false })).toBe(true);
  });
});
