import { toHalalas } from '../kitchen-experience/kitchen-experience.policy';

export function moneyFromHalalas(halalas: number): number {
  return Math.round(halalas) / 100;
}

export function priceHalalas(value: number | string | null | undefined): number | null {
  return toHalalas(value ?? null);
}

export function lineHalalas(price: number | string | null | undefined, quantity: number): number {
  return (priceHalalas(price) ?? 0) * quantity;
}

export function sameHalalas(
  left: number | string | null | undefined,
  right: number | string | null | undefined,
): boolean {
  const a = priceHalalas(left);
  const b = priceHalalas(right);
  return a != null && b != null && a === b;
}
