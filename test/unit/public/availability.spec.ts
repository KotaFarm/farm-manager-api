import { describe, expect, it } from 'vitest';
import { HOME_RESERVE, LOW_STOCK_KG, farmToday, shelfLifeDays, stockStatus } from '../../../src/modules/public/availability';

describe('shelf life', () => {
  const crop = (name: string, category = 'VEGETABLE' as const, days: number | null = null) =>
    shelfLifeDays({ name, category: category as never, shelfLifeDays: days });

  it("uses the owner's value first", () => {
    expect(crop('Palak', 'VEGETABLE', 9)).toBe(9);
  });

  it('picks a common-sense one by name: stored forms before fresh ones', () => {
    expect(crop('Methi seeds')).toBe(180);
    expect(crop('Urad Dal')).toBe(180);
    expect(crop('Garlic')).toBe(30);
    expect(crop('Potato')).toBe(30);
    expect(crop('Lemon')).toBe(14);
    expect(crop('Cauliflower')).toBe(7);
    expect(crop('Palak')).toBe(3);
    expect(crop('Methi')).toBe(3);
    expect(crop('Guava', 'FRUIT' as never)).toBe(4);
    expect(crop('Cucumber')).toBe(4); // not the fruit "ber" inside it
    expect(crop('Corn', 'GRAIN' as never)).toBe(3); // fresh cobs, not stored grain
    expect(crop('Chilli', 'SPICE' as never)).toBe(5); // green chilli, not dried spice
    expect(crop('Peanuts', 'LEGUME' as never)).toBe(180);
    expect(crop('Pomegranate', 'FRUIT' as never)).toBe(14);
  });

  it('falls back to the category', () => {
    expect(crop('Okra')).toBe(5);
    expect(crop('Tulsi', 'HERB' as never)).toBe(3);
    expect(crop('Barley', 'GRAIN' as never)).toBe(180);
  });
});

describe('stock status', () => {
  it('keeps a home share back and compares what is left with the low mark', () => {
    const kgFor = (left: number) => (left / (1 - HOME_RESERVE));
    expect(stockStatus(kgFor(LOW_STOCK_KG), 0, null)).toBe('AVAILABLE');
    expect(stockStatus(10, 7.5, null)).toBe('LOW'); // 8 sellable − 7.5 sold
    expect(stockStatus(10, 8, null)).toBe('UNAVAILABLE');
    expect(stockStatus(0, 0, null)).toBe('UNAVAILABLE');
  });

  it("the owner's override wins", () => {
    expect(stockStatus(0, 0, 'AVAILABLE')).toBe('AVAILABLE');
    expect(stockStatus(50, 0, 'OUT_OF_STOCK')).toBe('UNAVAILABLE');
  });
});

describe('farm day', () => {
  it("is the farm's own calendar day", () => {
    const now = new Date('2026-12-05T20:00:00Z'); // 01:30 on the 6th in India
    expect(farmToday('Asia/Kolkata', now)).toBe('2026-12-06');
    expect(farmToday('UTC', now)).toBe('2026-12-05');
    expect(farmToday('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
