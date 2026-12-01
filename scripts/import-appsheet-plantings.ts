/**
 * One-time import of the AppSheet "Plantings", "Trees" and "Progress" tabs.
 *
 *   npm run import:plantings -- --file "<path>/Kota Farm Activities (2026).xlsx" \
 *     --images "<Google Drive folder with the *_Images folders>" [--farm kovana] [--dry-run] [--skip-missing-photos]
 *
 * Run `npm run prisma:deploy && npm run prisma:seed` first (zones, tree
 * crops). Uses DATABASE_URL and, for photos, SUPABASE_URL +
 * SUPABASE_SERVICE_ROLE_KEY + SUPABASE_STORAGE_BUCKET.
 *
 * - Safe to re-run: rows are keyed appsheet:planting:<ID>, appsheet:tree:<ID>
 *   and appsheet:tree-check:<ID>; anything already imported is skipped.
 * - Each Progress row becomes one tree check with up to 4 photos, captioned
 *   Full, Trunk, Leaves and Extra.
 * - Stops before writing anything if a zone, method, status, health value or
 *   tree has no match, or a photo file is missing (unless --skip-missing-photos).
 * - --dry-run prints what would happen and writes nothing.
 */
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import 'dotenv/config';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { cropsByAppSheetId, readTab } from './import/appsheet';
import { cropResolver } from './import/crops-db';
import { nameIndex } from './import/daily-work';
import { IMAGE_TYPES, arg, filesByName, storageConfig, uploadPhoto } from './import/files';
import { type PlannedPhoto, planForest } from './import/plantings';

const prisma = new PrismaClient();

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Usage: npm run import:plantings -- --file <workbook.xlsx> --images <folder> [--farm kovana] [--dry-run] [--skip-missing-photos]');
  const dryRun = process.argv.includes('--dry-run');
  const slug = arg('farm') ?? 'kovana';
  const files = filesByName(arg('images'));

  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run npm run prisma:seed first`);
  const farmId = farm.id;

  const [plantingRows, treeRows, progressRows, cropRows, zones, doneP, doneT, doneC] = await Promise.all([
    readTab(file, 'Plantings'),
    readTab(file, 'Trees'),
    readTab(file, 'Progress'),
    readTab(file, 'Crops'),
    prisma.zone.findMany({ where: { farmId }, select: { id: true, name: true } }),
    prisma.planting.findMany({ where: { farmId, clientId: { startsWith: 'appsheet:' } }, select: { clientId: true } }),
    prisma.tree.findMany({ where: { farmId, clientId: { startsWith: 'appsheet:' } }, select: { id: true, clientId: true } }),
    prisma.treeCheck.findMany({ where: { farmId, clientId: { startsWith: 'appsheet:' } }, select: { clientId: true } }),
  ]);
  const plan = planForest({ plantings: plantingRows, trees: treeRows, progress: progressRows }, cropsByAppSheetId(cropRows), nameIndex(zones));
  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${plantingRows.length} plantings, ${treeRows.length} trees, ${progressRows.length} progress checks, ${files.size} photo files found.`);

  const unknown = Object.entries(plan.unknown).filter(([, v]) => v.length);
  if (unknown.length) {
    for (const [what, values] of unknown) console.log(`✗ Unknown ${what}: ${values.join(', ')}`);
    console.log('  Run npm run prisma:seed, or fix the sheet, then try again.');
    process.exitCode = 1;
    return;
  }

  const plantedDone = new Set(doneP.map((p) => p.clientId));
  const checkedDone = new Set(doneC.map((c) => c.clientId));
  const plantings = plan.plantings.filter((p) => !plantedDone.has(p.clientId));
  const checks = plan.checks.filter((c) => !checkedDone.has(c.clientId));
  const missing = [...plantings, ...checks].flatMap((x) => x.photos).filter((p) => !files.has(basename(p.path)));
  if (missing.length && !dryRun && !process.argv.includes('--skip-missing-photos')) {
    console.log(`✗ ${missing.length} photos not found in --images (e.g. ${missing.slice(0, 3).map((p) => p.path).join(', ')}).`);
    console.log('  Point --images at the AppSheet folder, or add --skip-missing-photos to import without them.');
    process.exitCode = 1;
    return;
  }

  // Fail now, not halfway through, if photos can't be uploaded.
  if (!dryRun && files.size) storageConfig();
  let uploaded = 0;
  const upload = async (folder: string, stem: string, photos: PlannedPhoto[]) => {
    const out: { farmId: string; url: string; source: PhotoSource; caption?: string; sortOrder: number }[] = [];
    for (const [i, p] of photos.entries()) {
      const local = files.get(basename(p.path));
      if (!local) continue;
      uploaded++;
      if (dryRun) continue;
      const ext = extname(local).toLowerCase();
      const name = `${stem}-${(p.caption ?? String(i + 1)).toLowerCase()}${ext}`;
      const url = await uploadPhoto(farmId, folder, name, readFileSync(local), IMAGE_TYPES[ext] ?? 'image/jpeg');
      out.push({ farmId, url, source: PhotoSource.SUPABASE, caption: p.caption, sortOrder: i });
    }
    return out;
  };

  const crops = await cropResolver(prisma, farmId, dryRun);

  // Trees first: checks point at them.
  const treeIds = new Map<string, bigint>(doneT.map((t) => [t.clientId as string, t.id]));
  let newTrees = 0;
  for (const [i, t] of plan.trees.entries()) {
    if (treeIds.has(t.clientId)) continue;
    const cropId = await crops.resolve(t.cropName);
    const id = dryRun
      ? BigInt(-1 - i)
      : (await prisma.tree.create({
          data: { farmId, tag: t.tag, cropId, zoneId: t.zoneId, taggedDate: t.taggedDate, health: t.health, notes: t.notes, clientId: t.clientId },
        })).id;
    treeIds.set(t.clientId, id);
    newTrees++;
  }

  for (const c of checks) {
    const photos = await upload('tree-checks/appsheet', c.appSheetId, c.photos);
    if (!dryRun) {
      await prisma.treeCheck.create({
        data: {
          farmId, treeId: treeIds.get(c.treeClientId) as bigint, checkDate: c.checkDate, notes: c.notes, clientId: c.clientId,
          photos: photos.length ? { create: photos } : undefined,
        },
      });
    }
  }

  for (const p of plantings) {
    const cropId = await crops.resolve(p.cropName);
    const photos = await upload('plantings/appsheet', p.appSheetId, p.photos);
    if (!dryRun) {
      await prisma.planting.create({
        data: {
          farmId, cropId, zoneId: p.zoneId, sowDate: p.sowDate, method: p.method, status: p.status, seedKg: p.seedKg,
          saplings: p.saplings, notes: p.notes, clientId: p.clientId, photos: photos.length ? { create: photos } : undefined,
        },
      });
    }
  }

  const verb = dryRun ? 'Would import' : 'Imported';
  console.log(`✓ ${verb} ${newTrees} trees, ${checks.length} tree checks, ${plantings.length} plantings (skipped ${plan.trees.length - newTrees + plan.checks.length - checks.length + plan.plantings.length - plantings.length} already imported).`);
  console.log(`  Photos: ${uploaded} ${dryRun ? 'to upload' : 'uploaded'}, ${missing.length} not found in --images.`);
  if (crops.created.length) console.log(`  New crops: ${[...new Set(crops.created)].join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
