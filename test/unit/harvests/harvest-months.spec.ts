import { describe, expect, it } from 'vitest';
import { BEST_MAX, bestMonths, toHarvestMonths } from '../../../src/modules/harvests/harvest-months.logic';

const row = (cropId: string, name: string, year: number, month: number, weightKg: number, count = 1) => ({
  cropId, name, localName: name === 'Okra' ? 'भिंडी' : null, year, month, weightKg, count,
});

describe('best months', () => {
  it('keeps months with at least half the top month, biggest first, at most three', () => {
    expect(bestMonths([{ month: 7, weightKg: 23.3 }, { month: 4, weightKg: 11.4 }, { month: 6, weightKg: 9.7 }])).toEqual([7]);
    expect(bestMonths([{ month: 11, weightKg: 49 }, { month: 12, weightKg: 64 }, { month: 5, weightKg: 26 }])).toEqual([12, 11]);
    const flat = [1, 2, 3, 4, 5].map((month) => ({ month, weightKg: 2 }));
    expect(bestMonths(flat)).toEqual([1, 2, 3]);
    expect(bestMonths(flat)).toHaveLength(BEST_MAX);
  });

  it('has none without harvests', () => {
    expect(bestMonths([])).toEqual([]);
    expect(bestMonths([{ month: 1, weightKg: 0 }])).toEqual([]);
  });
});

describe('toHarvestMonths', () => {
  it('gives every crop twelve months, years split, biggest crop first', () => {
    const out = toHarvestMonths([
      row('17', 'Okra', 2026, 7, 23.3, 10),
      row('17', 'Okra', 2025, 7, 1.1),
      row('17', 'Okra', 2026, 4, 11.4, 3),
      row('15', 'Guava', 2026, 12, '64' as never, '13' as never),
      row('15', 'Guava', 2026, 11, 49, 13),
      row('9', 'Beans', 2026, 2, 0.1 + 0.2),
    ]);
    expect(out.since).toBe('2025-07');
    expect(out.years).toEqual([2025, 2026]);
    expect(out.crops.map((c) => c.name)).toEqual(['Guava', 'Okra', 'Beans']);
    const okra = out.crops[1];
    expect(okra).toMatchObject({ cropId: '17', localName: 'भिंडी', weightKg: 35.8, count: 14, best: [7] });
    expect(okra.months).toHaveLength(12);
    expect(okra.months[6]).toEqual({
      month: 7, weightKg: 24.4, count: 11, years: [{ year: 2025, weightKg: 1.1 }, { year: 2026, weightKg: 23.3 }],
    });
    expect(okra.months[0]).toEqual({ month: 1, weightKg: 0, count: 0, years: [] });
    expect(out.crops[0]).toMatchObject({ weightKg: 113, count: 26, best: [12, 11] });
    expect(out.crops[2].months[1].weightKg).toBe(0.3);
  });

  it('ties go by name; nothing harvested is an empty answer', () => {
    expect(toHarvestMonths([row('2', 'Peas', 2026, 2, 5), row('1', 'Corn', 2026, 4, 5)]).crops.map((c) => c.name)).toEqual(['Corn', 'Peas']);
    expect(toHarvestMonths([])).toEqual({ since: null, years: [], crops: [] });
  });
});
