import {
  buffetEligible,
  canManageEventOffers,
  clarifyBookingOfferTerms,
  declaredPackageTotal,
  menuItemBookingQuote,
  packageBookingTerms,
  packageDisplayPrice,
  packageHasDeclaredPrice,
  packageSaleUnit,
} from './event-buffet.policy';

const home = {
  providerCategory: 'home_cooking',
  offersEventBuffet: false,
  eventBuffetAdminSuspended: false,
  registrationStatus: 'approved',
  isActive: true,
};

describe('event buffet policy', () => {
  it('keeps home kitchens closed until the cook enables buffet', () => {
    expect(buffetEligible(home)).toBe(false);
    expect(buffetEligible({ ...home, offersEventBuffet: true })).toBe(true);
  });

  it('hides buffet when admin suspends without changing the cook choice', () => {
    expect(buffetEligible({ ...home, offersEventBuffet: true, eventBuffetAdminSuspended: true })).toBe(false);
    expect(canManageEventOffers({ ...home, offersEventBuffet: true, eventBuffetAdminSuspended: true })).toBe(false);
  });

  it('keeps original event providers eligible without the home toggle', () => {
    expect(
      buffetEligible({
        providerCategory: 'private_events',
        offersEventBuffet: false,
        eventBuffetAdminSuspended: false,
        registrationStatus: 'approved',
        isActive: true,
      }),
    ).toBe(true);
  });

  it('computes declared totals from person or package price', () => {
    expect(packageHasDeclaredPrice({ pricePerPerson: 80 })).toBe(true);
    expect(declaredPackageTotal({ pricePerPerson: 80 }, 8)).toBe(640);
    expect(declaredPackageTotal({ priceTotal: 1200 }, 8)).toBe(1200);
    expect(declaredPackageTotal({ pricePerPerson: 90.5 }, 8)).toBe(724);
    expect(menuItemBookingQuote({ price: 100, saleUnit: 'شخص' }, 5).amount).toBe(500);
    expect(menuItemBookingQuote({ price: 90.5, saleUnit: 'شخص' }, 8).amount).toBe(724);
    expect(menuItemBookingQuote({ price: 1500, saleUnit: 'باقة' }, 8).amount).toBe(1500);
    expect(menuItemBookingQuote({ price: null, saleUnit: 'شخص' }, 5).priceMode).toBe('quote');
    expect(declaredPackageTotal({ pricePerPerson: 90.5, priceTotal: 1500 }, 8)).toBe(1500);
    expect(packageSaleUnit({ pricePerPerson: 90.5, priceTotal: 1500 })).toBe('باقة');
    expect(packageDisplayPrice({ pricePerPerson: 90.5, priceTotal: 1500 })).toBe(1500);
    expect(packageSaleUnit({ pricePerPerson: 90.5 })).toBe('شخص');
    expect(packageHasDeclaredPrice({})).toBe(false);
  });

  it('records the adopted package total when both prices exist', () => {
    expect(
      packageBookingTerms({ pricePerPerson: 90.5, priceTotal: 1500, minGuests: 8 }, 8),
    ).toContain('المبلغ المعتمد 1500 إجمالي الباقة');
    expect(
      clarifyBookingOfferTerms({
        offerTerms: '90.5 للشخص · 1500 إجمالي · حد أدنى 8',
        quotedAmount: 1500,
        offerUnit: 'باقة',
      }),
    ).toContain('المبلغ المعتمد 1500 إجمالي الباقة');
  });

  it('does not mark a quote as adopted before the customer accepts it', () => {
    expect(
      clarifyBookingOfferTerms({
        offerTerms: 'عرض الشيف',
        quotedAmount: 200,
        offerUnit: 'باقة',
        status: 'quoted',
        priceMode: 'quote',
      }),
    ).not.toContain('المبلغ المعتمد');
  });
});
