import { describe, expect, it } from 'vitest';
import { DEMO_PREFIX, DEMO_WORKERS, demoPlan, rng } from '../../../scripts/demo/plan';

const catalog = {
  types: ['Irrigation', 'Weeding', 'Harvesting', 'Pruning', 'Other', 'Mulching'],
  zones: ['Vegetable Beds', 'Boundary'],
  harvestCrops: ['Okra', 'Tomato', 'Kale'],
  plantingCrops: ['Tomato'],
};
const today = new Date('2026-12-01T10:00:00Z');

describe('demo data', () => {
  it('repeats exactly for the same seed', () => {
    expect(rng(1)()).toBe(rng(1)());
    expect(demoPlan(catalog, today)).toEqual(demoPlan(catalog, today));
    expect(demoPlan(catalog, today, 30, 8)).not.toEqual(demoPlan(catalog, today));
  });

  it('makes realistic, tagged rows for past working days only', () => {
    const plan = demoPlan(catalog, today);
    const all = [...plan.work, ...plan.harvests, ...plan.sales, ...plan.plantings];
    expect(all.length).toBeGreaterThan(60);
    expect(all.every((x) => x.clientId.startsWith(DEMO_PREFIX))).toBe(true);
    expect(new Set(all.map((x) => x.clientId)).size).toBe(all.length);
    expect(all.every((x) => x.date < new Date('2026-12-01T00:00:00Z') && x.date.getUTCDay() !== 0)).toBe(true);
    for (const w of plan.work) {
      expect(DEMO_WORKERS).toContain(w.worker);
      expect(w.lines.length).toBeGreaterThan(0);
      for (const l of w.lines) {
        expect(l.type).not.toBe('Other');
        expect(l.workerCount).toBeGreaterThanOrEqual(1);
        expect(l.hoursEach).toBeGreaterThan(0);
      }
      expect(w.description).toContain('●');
    }
    expect(plan.work.some((w) => w.description.includes('Mulching'))).toBe(true); // types without a note use their name
    for (const s of plan.sales) {
      expect(s.amountInr % 10).toBe(0);
      expect(s.quantityKg).toBeGreaterThan(0);
    }
    expect(plan.sales.some((s) => s.crop === 'Kale')).toBe(true); // unknown price → ₹50/kg
    expect(plan.plantings.length).toBeGreaterThan(2);
    expect(new Set(plan.harvests.map((h) => h.quality)).size).toBe(3);
  });
});
