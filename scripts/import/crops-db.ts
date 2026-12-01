/**
 * Find (or, outside a dry run, create) our crop for each AppSheet crop name.
 * Shared by the import scripts that point at crops.
 */
import type { PrismaClient } from '@prisma/client';
import { cropIndex, matchCrop, splitCropName } from './appsheet';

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
