/**
 * Find (or, outside a dry run, create) our crop for each AppSheet crop name.
 * Shared by the import scripts that point at crops.
 */
import type { PrismaClient } from '@prisma/client';
import { cropIndex, matchCrop, splitCropName, text, type Row } from './appsheet';

export async function cropResolver(prisma: PrismaClient, farmId: string, dryRun: boolean) {
  const crops = await prisma.crop.findMany({ where: { farmId }, include: { aliases: true } });
  const index = cropIndex(crops);
  const created: string[] = [];
  let fake = -1n;
  return {
    created,
    /** Our crop id for an AppSheet crop name; creates the crop if none matches. */
    async resolve(appSheetName: string): Promise<bigint> {
      const found = matchCrop(appSheetName, index);
      if (found !== undefined) return found;
      const { name, alias } = splitCropName(appSheetName);
      const id = dryRun
        ? fake--
        : (await prisma.crop.create({ data: { farmId, name, aliases: alias ? { create: { alias } } : undefined } })).id;
      created.push(name);
      index.set(name.toLowerCase(), id);
      if (alias) index.set(alias.toLowerCase(), id);
      return id;
    },
  };
}

/**
 * Copy each AppSheet Crops-tab row's public details (Description, and a
 * "Shelf Life (days)" column if the tab has one) onto our crop, only where
 * ours is still empty: a value the owner set in the app is never replaced.
 * Returns how many crops got something (or would, in a dry run).
 */
export async function fillCropDetails(
  prisma: PrismaClient,
  farmId: string,
  cropRows: Row[],
  dryRun: boolean,
): Promise<number> {
  const crops = await prisma.crop.findMany({
    where: { farmId },
    select: { id: true, name: true, description: true, shelfLifeDays: true, aliases: { select: { alias: true } } },
  });
  const index = cropIndex(crops);
  const byId = new Map(crops.map((c) => [c.id, c]));
  let filled = 0;
  for (const row of cropRows) {
    const crop = byId.get(matchCrop(text(row['Crop']), index) ?? -1n);
    if (!crop) continue;
    const shelfKey = Object.keys(row).find((k) => k.trim().toLowerCase().startsWith('shelf'));
    const shelf = shelfKey ? Math.round(Number(text(row[shelfKey]))) : NaN;
    const description = text(row['Description']).slice(0, 300) || null;
    const data = {
      description: !crop.description && description ? description : undefined,
      shelfLifeDays: !crop.shelfLifeDays && shelf >= 1 && shelf <= 365 ? shelf : undefined,
    };
    if (data.description === undefined && data.shelfLifeDays === undefined) continue;
    filled++;
    if (!dryRun) await prisma.crop.update({ where: { id: crop.id }, data });
  }
  return filled;
}
