type BuffetVendor = {
  providerCategory?: string | null;
  offersEventBuffet?: boolean | null;
  eventBuffetAdminSuspended?: boolean | null;
  registrationStatus?: string | null;
  isActive?: boolean | null;
};

export function cookOffersBuffet(vendor: BuffetVendor): boolean {
  if (vendor.providerCategory === 'private_events') return true;
  return vendor.providerCategory === 'home_cooking' && vendor.offersEventBuffet === true;
}

export function adminAllowsBuffet(vendor: BuffetVendor): boolean {
  if (vendor.eventBuffetAdminSuspended) return false;
  if (vendor.registrationStatus !== 'approved') return false;
  return vendor.isActive === true;
}

export function buffetEligible(vendor: BuffetVendor): boolean {
  return cookOffersBuffet(vendor) && adminAllowsBuffet(vendor);
}

export function canManageEventOffers(vendor: BuffetVendor): boolean {
  if (vendor.providerCategory === 'private_events') return vendor.registrationStatus === 'approved';
  return buffetEligible(vendor);
}

export function packageHasDeclaredPrice(offer: {
  pricePerPerson?: number | string | null;
  priceTotal?: number | string | null;
}): boolean {
  return offer.pricePerPerson != null || offer.priceTotal != null;
}

function moneyHalalas(value: number | string): number {
  return Math.round(Number(value) * 100);
}

/** سعر الشخص يُضرب في عدد الضيوف. أي وحدة أخرى، ومنها الباقة، تبقى مبلغًا ثابتًا. غياب السعر يعني عرض سعر. */
export function menuItemBookingQuote(
  item: { price?: number | string | null; saleUnit?: string | null },
  guests: number,
): { priceMode: 'priced' | 'quote'; amount: number | null; unit: string | null } {
  if (item.price === null || item.price === undefined || item.price === '') {
    return { priceMode: 'quote', amount: null, unit: item.saleUnit || null };
  }
  const unit = item.saleUnit || null;
  const halalas = moneyHalalas(item.price);
  if (unit === 'شخص') {
    return { priceMode: 'priced', amount: (halalas * guests) / 100, unit };
  }
  return { priceMode: 'priced', amount: halalas / 100, unit: unit || 'باقة' };
}

export function declaredPackageTotal(
  offer: { pricePerPerson?: number | string | null; priceTotal?: number | string | null },
  guests: number,
): number | null {
  if (offer.priceTotal != null && offer.priceTotal !== '') return moneyHalalas(offer.priceTotal) / 100;
  if (offer.pricePerPerson != null && offer.pricePerPerson !== '') {
    return (moneyHalalas(offer.pricePerPerson) * guests) / 100;
  }
  return null;
}

/** السعر الإجمالي إن وُجد يتقدّم على سعر الشخص، حتى لو حُفظ السعران معًا. */
export function packageSaleUnit(offer: {
  pricePerPerson?: number | string | null;
  priceTotal?: number | string | null;
}): 'باقة' | 'شخص' {
  if (offer.priceTotal != null && offer.priceTotal !== '') return 'باقة';
  if (offer.pricePerPerson != null && offer.pricePerPerson !== '') return 'شخص';
  return 'باقة';
}

export function packageDisplayPrice(offer: {
  pricePerPerson?: number | string | null;
  priceTotal?: number | string | null;
}): number | null {
  if (offer.priceTotal != null && offer.priceTotal !== '') return Number(offer.priceTotal);
  if (offer.pricePerPerson != null && offer.pricePerPerson !== '') return Number(offer.pricePerPerson);
  return null;
}

export function packageBookingTerms(
  offer: {
    description?: string | null;
    pricePerPerson?: number | string | null;
    priceTotal?: number | string | null;
    minGuests?: number | null;
  },
  guests: number,
): string {
  const adopted = declaredPackageTotal(offer, guests);
  const unit = packageSaleUnit(offer);
  return [
    offer.description,
    offer.pricePerPerson != null && offer.pricePerPerson !== '' ? `${offer.pricePerPerson} للشخص` : null,
    offer.priceTotal != null && offer.priceTotal !== '' ? `${offer.priceTotal} إجمالي` : null,
    adopted != null
      ? unit === 'باقة'
        ? `المبلغ المعتمد ${adopted} إجمالي الباقة`
        : `المبلغ المعتمد ${adopted}`
      : null,
    `حد أدنى ${offer.minGuests ?? 1}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function clarifyBookingOfferTerms(request: {
  offerTerms?: string | null;
  quotedAmount?: number | string | null;
  offerUnit?: string | null;
  status?: string | null;
  priceMode?: string | null;
}): string | null {
  const terms = (request.offerTerms || '').trim();
  if (request.status === 'quoted' && request.priceMode === 'quote') {
    return terms.replace(/\s*·\s*المبلغ المعتمد[^\n·]*/g, '').trim() || request.offerTerms || null;
  }
  if (request.quotedAmount == null || request.quotedAmount === '') {
    return request.offerTerms ?? null;
  }
  const amount = Number(request.quotedAmount);
  const adopted =
    request.offerUnit === 'باقة'
      ? `المبلغ المعتمد ${amount} إجمالي الباقة`
      : `المبلغ المعتمد ${amount}`;
  if (terms.includes('المبلغ المعتمد')) return terms;
  return terms ? `${terms} · ${adopted}` : adopted;
}
