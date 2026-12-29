import { cashSelectionAllowed } from './event-request.presenter';
import { EventRequestType } from './entities/event-request.entity';

describe('cashSelectionAllowed', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    process.env.KITCHEN_EXPERIENCE_MODE = 'pilot';
    process.env.KITCHEN_EXPERIENCE_ENABLED = 'true';
    process.env.KITCHEN_EXPERIENCE_VENDOR_IDS = 'pilot-kitchen';
  });
  afterAll(() => {
    process.env = saved;
  });

  it('allows chef booking cash only for enabled kitchens', () => {
    expect(cashSelectionAllowed({ requestType: EventRequestType.GRILLING, vendorId: 'pilot-kitchen' })).toBe(true);
    expect(cashSelectionAllowed({ requestType: EventRequestType.POPULAR_COOKING, vendorId: 'other' })).toBe(false);
  });

  it('keeps home cooking cash unchanged', () => {
    expect(cashSelectionAllowed({ requestType: EventRequestType.HOME_COOKING, vendorId: 'other' })).toBe(true);
  });
});
