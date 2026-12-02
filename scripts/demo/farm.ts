import { PrismaClient } from '@prisma/client';

/** A new farm with the same crops, work types and fields as kovana, so its workers can add entries. */
export async function createFarm(prisma: PrismaClient, slug: string, name: string) {
  const from = await prisma.farm.findUnique({ where: { slug: 'kovana' } });
  if (!from) throw new Error('No kovana farm to copy crops, work types and fields from.');
  const farm = await prisma.farm.create({ data: { name, slug, timezone: from.timezone, isActive: true } });
  const where = { farmId: from.id, active: true };
  const [crops, types, zones] = await Promise.all([
    prisma.crop.findMany({ where }),
    prisma.activityType.findMany({ where }),
    prisma.zone.findMany({ where }),
  ]);
  await prisma.crop.createMany({
    data: crops.map((c) => ({ farmId: farm.id, name: c.name, localName: c.localName, category: c.category, baselineKg: c.baselineKg })),
  });
  await prisma.activityType.createMany({
    data: types.map((t) => ({ farmId: farm.id, name: t.name, localName: t.localName, icon: t.icon, sortOrder: t.sortOrder })),
  });
  await prisma.zone.createMany({ data: zones.map((z) => ({ farmId: farm.id, name: z.name, sortOrder: z.sortOrder })) });
  console.log(`Farm made: ${name} (${crops.length} crops, ${types.length} work types, ${zones.length} fields)`);
  return farm;
}
