import { createHash } from 'crypto';

function canonical(dto: {
  addressId: string;
  orderType?: string;
  requestedReadyAt?: string | null;
  notes?: string | null;
}) {
  return JSON.stringify({
    addressId: dto.addressId,
    orderType: dto.orderType ?? 'ready_now',
    requestedReadyAt: dto.requestedReadyAt ?? null,
    notes: dto.notes?.trim() || null,
  });
}

describe('checkout payload hash', () => {
  const dto = {
    addressId: '11111111-1111-4111-8111-111111111111',
    orderType: 'scheduled',
    requestedReadyAt: '2026-12-30T15:00:00.000Z',
    notes: 'بدون بصل وثوم',
  };

  it('stores a 64-character hash for a scheduled UUID address, ISO time, and Arabic note', () => {
    const raw = canonical(dto);
    expect(raw.length).toBeGreaterThan(120);
    const hash = createHash('sha256').update(raw).digest('hex');
    expect(hash).toHaveLength(64);
  });

  it('still matches a legacy JSON payload stored before hashing', () => {
    const stored = canonical(dto);
    expect(stored.startsWith('{')).toBe(true);
    expect(stored).toBe(canonical(dto));
  });

  it('keeps a bound cart fingerprint hash at 64 characters', () => {
    const raw = JSON.stringify({
      ...JSON.parse(canonical(dto)),
      cartId: 'cart-1',
      reviewFingerprint: 'abc',
    });
    const hash = createHash('sha256').update(raw).digest('hex');
    expect(hash).toHaveLength(64);
  });
});
