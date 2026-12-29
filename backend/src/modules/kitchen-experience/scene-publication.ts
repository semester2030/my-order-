import { EntityManager } from 'typeorm';
import { KitchenCircle } from './entities/kitchen-circle.entity';
import { CIRCLE_TEMPLATES, eventOfferCircle, sceneClassification, supportsKitchenScene } from './kitchen-experience.policy';
import { buffetEligible } from '../private-events/event-buffet.policy';
import type { Vendor } from '../vendors/entities/vendor.entity';
import type { MenuItem } from '../menu/entities/menu-item.entity';

export async function hiddenKitchenCircles(manager: EntityManager, vendorId: string): Promise<Set<string>> {
  const hidden = await manager.getRepository(KitchenCircle).find({
    where: { vendorId, published: false },
    select: ['key'],
  });
  return new Set(hidden.map((circle) => circle.key));
}

export function menuOfferPublished(category: string, item: MenuItem, hidden: Set<string>): boolean {
  if (!item.isAvailable || item.profilePromo || !supportsKitchenScene(category)) return false;
  const { circleKey, offerKind } = sceneClassification(category, item);
  if (circleKey === 'buffets' || hidden.has(circleKey)) return false;
  if (category === 'home_cooking' && offerKind === 'booking' && /بوفيه/.test(item.name)) return false;
  return CIRCLE_TEMPLATES[category].some((circle) => circle.key === circleKey);
}

export function packagePublished(vendor: Vendor, serviceType: string, hidden: Set<string>): boolean {
  if (vendor.registrationStatus !== 'approved' || !vendor.isActive) return false;
  if (hidden.has(eventOfferCircle(serviceType))) return false;
  if (vendor.providerCategory === 'home_cooking') {
    return serviceType === 'buffet' && !hidden.has('services') && buffetEligible(vendor);
  }
  return vendor.providerCategory === 'private_events' && (serviceType !== 'buffet' || buffetEligible(vendor));
}

export function onSiteBookingAvailable(category: string, hidden: Set<string>): boolean {
  if (category === 'popular_cooking') return !hidden.has('cooking_options');
  return category === 'grilling' && !hidden.has('packages');
}
