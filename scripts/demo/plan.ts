/**
 * Made-up but realistic farm activity for trying out the app's screens:
 * work entries with people × hours, harvests, sales and plantings over the
 * last few weeks. Pure and repeatable (same input → same rows). Every row's
 * clientId starts with "demo:" so `npm run demo -- remove` can take it all out.
 */

export const DEMO_PREFIX = 'demo:';
export const DEMO_WORKERS = ['Ramesh (demo)', 'Sita (demo)', 'Mohan (demo)'];

/** Small seeded random number generator (mulberry32), so runs repeat. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Catalog {
  types: string[];
  zones: string[];
  harvestCrops: string[];
  plantingCrops: string[];
}

export interface DemoWork {
  clientId: string;
  date: Date;
  worker: string;
  description: string;
  lines: { type: string; zone: string; workerCount: number; hoursEach: number }[];
}
export interface DemoHarvest {
  clientId: string;
  date: Date;
  worker: string;
  crop: string;
  weightKg: number;
  quality: 'HIGH' | 'MEDIUM' | 'LOW';
}
export interface DemoSale {
  clientId: string;
  date: Date;
  crop: string;
  quantityKg: number;
  amountInr: number;
}
export interface DemoPlanting {
  clientId: string;
  date: Date;
  worker: string;
  crop: string;
  zone: string;
  method: 'TRANSPLANT' | 'NURSERY' | 'OWN_SEED' | 'PURCHASED_SEED';
  saplings: number;
}

const NOTES: Record<string, string> = {
  Irrigation: 'Drip lines checked and run',
  Weeding: 'Hand weeding between rows',
  Harvesting: 'Morning picking',
  Planting: 'New seedlings put in',
  'Land Prep': 'Beds dug and FYM added',
  'Pest Control': 'Neem oil spray',
  Pruning: 'Dry branches cut back',
  Maintenance: 'Fixed fence and cleaned drains',
};

const PRICE_PER_KG: Record<string, number> = { Okra: 40, Tomato: 50, Palak: 30, Brinjal: 40, Cowpea: 60, Guava: 100, Methi: 120 };

/** `days` days of activity ending the day before `today` (UTC dates). */
export function demoPlan(catalog: Catalog, today: Date, days = 30, seed = 7) {
  const r = rng(seed);
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
  const types = catalog.types.filter((t) => t !== 'Other');
  const day = (i: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));

  const work: DemoWork[] = [];
  const harvests: DemoHarvest[] = [];
  const sales: DemoSale[] = [];
  const plantings: DemoPlanting[] = [];

  for (let i = days; i >= 1; i--) {
    const date = day(i);
    if (date.getUTCDay() === 0) continue; // Sundays off
    for (const worker of DEMO_WORKERS) {
      if (r() < 0.15) continue; // the odd day away
      const n = 1 + Math.floor(r() * 3);
      const lines = Array.from({ length: n }, () => ({
        type: pick(types),
        zone: pick(catalog.zones),
        workerCount: 1 + Math.floor(r() * 3),
        hoursEach: pick([1, 1.5, 2, 2.5, 3, 4]),
      }));
      work.push({
        clientId: `${DEMO_PREFIX}work:${i}:${worker}`,
        date,
        worker,
        description: lines.map((l) => `● ${NOTES[l.type] ?? l.type} (${l.zone})`).join('\n'),
        lines,
      });
    }
    if (r() < 0.6) {
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
        const crop = pick(catalog.harvestCrops);
        const weightKg = round(0.5 + r() * 6, 2);
        harvests.push({
          clientId: `${DEMO_PREFIX}harvest:${i}:${k}`,
          date,
          worker: pick(DEMO_WORKERS),
          crop,
          weightKg,
          quality: r() < 0.6 ? 'HIGH' : r() < 0.8 ? 'MEDIUM' : 'LOW',
        });
        if (r() < 0.5) {
          const quantityKg = round(weightKg * (0.5 + r() * 0.5), 2);
          sales.push({ clientId: `${DEMO_PREFIX}sale:${i}:${k}`, date, crop, quantityKg, amountInr: Math.round((quantityKg * (PRICE_PER_KG[crop] ?? 50)) / 10) * 10 });
        }
      }
    }
    if (i % 7 === 3) {
      plantings.push({
        clientId: `${DEMO_PREFIX}planting:${i}`,
        date,
        worker: pick(DEMO_WORKERS),
        crop: pick(catalog.plantingCrops),
        zone: pick(catalog.zones),
        method: pick(['TRANSPLANT', 'NURSERY', 'OWN_SEED', 'PURCHASED_SEED'] as const),
        saplings: 10 + Math.floor(r() * 60),
      });
    }
  }
  return { work, harvests, sales, plantings };
}
