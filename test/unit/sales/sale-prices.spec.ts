import { describe, expect, it } from 'vitest';
import { BEST_MAX, bestPriceMonths, toSalePrices, type PriceGroupRow } from '../../../src/modules/sales/sale-prices.logic';

const row = (cropId: string, name: string, year: number, month: number, amountInr: number, kg: number, count = 1, low = amountInr / kg, high = amountInr / kg): PriceGroupRow => ({
  cropId, name, localName: name === 'Palak' ? 'पालक' : null, year, month, amountInr, kg, count, low, high,
});

describe('best price months', () => {
  it('keeps months within 90% of the top price, highest first, never thin ones, at most three', () => {
    const m = (month: number, perKg: number | null, thin = false) => ({ month, perKg, thin });
    expect(bestPriceMonths([m(8, 35), m(11, 116), m(12, 50, true)])).toEqual([11]);
    // Okra: Sep's 0.2 kg at ₹95 is thin, so August is best.
    expect(bestPriceMonths([m(8, 27), m(9, 95, true)])).toEqual([8]);
    expect(bestPriceMonths([m(3, 50), m(1, 50), m(2, 46), m(4, 40)])).toEqual([1, 3, 2]);
    const flat = [1, 2, 3, 4, 5].map((month) => m(month, 60));
    expect(bestPriceMonths(flat)).toHaveLength(BEST_MAX);
  });

  it('has none without solid sales', () => {
    expect(bestPriceMonths([])).toEqual([]);
    expect(bestPriceMonths([{ month: 1, perKg: null, thin: false }, { month: 2, perKg: 90, thin: true }])).toEqual([]);
  });
});

describe('toSalePrices', () => {
  it('gives every crop twelve months of rupees per kg, years split, most kilograms first', () => {
    const out = toSalePrices([
      row('4', 'Palak', 2026, 11, 360, 3.11, 3, 108.11, 120),
      row('4', 'Palak', 2026, 8, 70, 2, 2, 30, 40),
      row('4', 'Palak', 2026, 12, 25, 0.5),
      row('4', 'Palak', 2025, 11, '200' as never, '2' as never, '2' as never, '90' as never, '110' as never),
      row('15', 'Guava', 2026, 11, 2310, 32.16, 8, 50, 120),
    ]);
    expect(out.since).toBe('2025-11');
    expect(out.years).toEqual([2025, 2026]);
    expect(out.crops.map((c) => c.name)).toEqual(['Guava', 'Palak']);
    const palak = out.crops[1];
    expect(palak).toMatchObject({ cropId: '4', localName: 'पालक', kg: 7.61, count: 8, perKg: 86.07, best: [11] });
    expect(palak.months).toHaveLength(12);
    expect(palak.months[10]).toEqual({
      month: 11, perKg: 109.59, kg: 5.11, count: 5, low: 90, high: 120, thin: false,
      years: [{ year: 2025, perKg: 100 }, { year: 2026, perKg: 115.76 }],
    });
    expect(palak.months[11]).toMatchObject({ perKg: 50, thin: true });
    expect(palak.months[0]).toEqual({ month: 1, perKg: null, kg: 0, count: 0, low: null, high: null, thin: false, years: [] });
  });

  it('is empty with no priced sales, and ties sort by name', () => {
    expect(toSalePrices([])).toEqual({ since: null, years: [], crops: [] });
    expect(toSalePrices([row('2', 'Okra', 2026, 8, 50, 2), row('1', 'Brinjal', 2026, 8, 40, 2)]).crops.map((c) => c.name)).toEqual(['Brinjal', 'Okra']);
  });
});
