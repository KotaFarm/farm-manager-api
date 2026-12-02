/**
 * Add or remove made-up activity, so the app's screens have something to
 * show while real data is still coming in.
 *
 *   npm run demo -- add      [--farm kovana]   # 3 demo workers (PIN 123456) + ~30 days of entries
 *   npm run demo -- remove   [--farm kovana]   # deletes every demo row and the demo workers
 *
 * Demo rows have a clientId starting "demo:" and demo workers end in
 * "(demo)", so real data is never touched. Re-running add skips rows that
 * are already there. Uses DATABASE_URL.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPin } from '../src/common/auth/secrets';
import { arg } from './import/files';
import { DEMO_PREFIX, DEMO_WORKERS, demoPlan } from './demo/plan';

const prisma = new PrismaClient();
const DEMO_PIN = '123456';

async function main() {
  const mode = process.argv[2];
  if (mode !== 'add' && mode !== 'remove') throw new Error('Usage: npm run demo -- add|remove [--farm kovana]');
  const slug = arg('farm') ?? 'kovana';
  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run npm run prisma:seed first`);
  const farmId = farm.id;
  const demo = { farmId, clientId: { startsWith: DEMO_PREFIX } };

  if (mode === 'remove') {
    const [a, h, s, p] = await prisma.$transaction([
      prisma.activity.deleteMany({ where: demo }),
      prisma.harvest.deleteMany({ where: demo }),
      prisma.sale.deleteMany({ where: demo }),
      prisma.planting.deleteMany({ where: demo }),
    ]);
    const w = await prisma.worker.deleteMany({ where: { farmId, name: { in: DEMO_WORKERS } } });
    console.log(`✓ Removed ${a.count} work entries, ${h.count} harvests, ${s.count} sales, ${p.count} plantings and ${w.count} demo workers.`);
    return;
  }

  const [types, zones, crops] = await Promise.all([
    prisma.activityType.findMany({ where: { farmId, active: true }, select: { id: true, name: true } }),
    prisma.zone.findMany({ where: { farmId, active: true }, select: { id: true, name: true } }),
    prisma.crop.findMany({ where: { farmId, active: true }, select: { id: true, name: true } }),
  ]);
  const id = <T extends { id: bigint; name: string }>(xs: T[]) => new Map(xs.map((x) => [x.name, x.id]));
  const typeId = id(types);
  const zoneId = id(zones);
  const cropId = id(crops);
  const has = (names: string[]) => names.filter((n) => cropId.has(n));

  const pinHash = await hashPin(DEMO_PIN);
  const workerId = new Map<string, string>();
  for (const name of DEMO_WORKERS) {
    const w = await prisma.worker.upsert({ where: { farmId_name: { farmId, name } }, update: {}, create: { farmId, name, pinHash, pinDigits: DEMO_PIN.length } });
    workerId.set(name, w.id);
  }

  const plan = demoPlan(
    {
      types: types.map((t) => t.name),
      zones: zones.map((z) => z.name),
      harvestCrops: has(['Okra', 'Tomato', 'Palak', 'Brinjal', 'Cowpea', 'Guava']),
      plantingCrops: has(['Tomato', 'Brinjal', 'Chilli', 'Palak', 'Coriander', 'Okra']),
    },
    new Date(),
  );

  const existing = new Set(
    (
      await Promise.all([
        prisma.activity.findMany({ where: demo, select: { clientId: true } }),
        prisma.harvest.findMany({ where: demo, select: { clientId: true } }),
        prisma.sale.findMany({ where: demo, select: { clientId: true } }),
        prisma.planting.findMany({ where: demo, select: { clientId: true } }),
      ])
    )
      .flat()
      .map((x) => x.clientId),
  );
  const fresh = <T extends { clientId: string }>(xs: T[]) => xs.filter((x) => !existing.has(x.clientId));

  const work = fresh(plan.work);
  for (const w of work) {
    await prisma.activity.create({
      data: {
        farmId, activityDate: w.date, description: w.description, clientId: w.clientId, workerId: workerId.get(w.worker),
        lines: { create: w.lines.map((l, i) => ({ activityTypeId: typeId.get(l.type) as bigint, zoneId: zoneId.get(l.zone), workerCount: l.workerCount, hoursEach: l.hoursEach, sortOrder: i })) },
      },
    });
  }
  const harvests = fresh(plan.harvests);
  await prisma.harvest.createMany({
    data: harvests.map((h) => ({ farmId, harvestDate: h.date, cropId: cropId.get(h.crop) as bigint, weightKg: h.weightKg, quality: h.quality, clientId: h.clientId, workerId: workerId.get(h.worker) })),
  });
  const sales = fresh(plan.sales);
  await prisma.sale.createMany({
    data: sales.map((s) => ({ farmId, saleDate: s.date, cropId: cropId.get(s.crop), quantityKg: s.quantityKg, amountInr: s.amountInr, clientId: s.clientId })),
  });
  const plantings = fresh(plan.plantings);
  await prisma.planting.createMany({
    data: plantings.map((p) => ({ farmId, sowDate: p.date, cropId: cropId.get(p.crop) as bigint, zoneId: zoneId.get(p.zone), method: p.method, status: 'GROWING' as const, saplings: p.saplings, clientId: p.clientId, workerId: workerId.get(p.worker) })),
  });

  console.log(`✓ Added ${work.length} work entries, ${harvests.length} harvests, ${sales.length} sales and ${plantings.length} plantings.`);
  console.log(`  Demo workers: ${DEMO_WORKERS.join(', ')} — PIN ${DEMO_PIN}. Take it all out with: npm run demo -- remove`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
