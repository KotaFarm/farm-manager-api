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
 * - Safe to re-run, and run daily as a sync: rows are keyed
 *   appsheet:planting:<ID>, appsheet:tree:<ID> and appsheet:tree-check:<ID>.
 *   Later runs add new rows, update ones changed in AppSheet (except rows
 *   edited in the app) and add photos added since.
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
import { exifFromJpeg, type ExifMeta } from './import/exif';
import { IMAGE_TYPES, arg, filesByName, storageConfig, uploadPhoto } from './import/files';
import { type PlannedPhoto, planForest } from './import/plantings';
import { changes, hasPhoto, isEmpty, photoFileName } from './import/sync';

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
    prisma.planting.findMany({
      where: { farmId, clientId: { startsWith: 'appsheet:' } },
      select: {
        id: true, clientId: true, cropId: true, zoneId: true, sowDate: true, method: true, status: true, seedKg: true,
        saplings: true, notes: true, updatedBy: true, photos: { select: { url: true } },
      },
    }),
    prisma.tree.findMany({
      where: { farmId, clientId: { startsWith: 'appsheet:' } },
      select: { id: true, clientId: true, tag: true, cropId: true, zoneId: true, taggedDate: true, health: true, notes: true, updatedBy: true },
    }),
    prisma.treeCheck.findMany({
      where: { farmId, clientId: { startsWith: 'appsheet:' } },
      select: { id: true, clientId: true, checkDate: true, notes: true, photos: { select: { url: true } } },
    }),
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

  const oldPlantings = new Map(doneP.map((x) => [x.clientId as string, x]));
  const oldTrees = new Map(doneT.map((x) => [x.clientId as string, x]));
  const oldChecks = new Map(doneC.map((x) => [x.clientId as string, x]));

  // Photos not saved yet: for new rows, and ones added in AppSheet later.
  type Todo = { stem: string; photo: PlannedPhoto; i: number; local?: string };
  const pendingFor = (stem: string, photos: PlannedPhoto[], saved: string[]): Todo[] =>
    photos
      .map((photo, i) => ({ stem, photo, i, local: files.get(basename(photo.path)) }))
      .filter((x) => !x.local || !hasPhoto(saved, photoFileName(stem, x.i, extname(x.local).toLowerCase(), x.photo.caption)));
  const plantingPhotos = new Map(plan.plantings.map((p) => [p.clientId, pendingFor(p.appSheetId, p.photos, oldPlantings.get(p.clientId)?.photos.map((x) => x.url) ?? [])]));
  const checkPhotos = new Map(plan.checks.map((c) => [c.clientId, pendingFor(c.appSheetId, c.photos, oldChecks.get(c.clientId)?.photos.map((x) => x.url) ?? [])]));
  const pending = [...plantingPhotos.values(), ...checkPhotos.values()].flat();
  const missing = pending.filter((x) => !x.local).map((x) => x.photo.path);
  if (missing.length && !dryRun && !process.argv.includes('--skip-missing-photos')) {
    console.log(`✗ ${missing.length} photos not found in --images (e.g. ${missing.slice(0, 3).join(', ')}).`);
    console.log('  Point --images at the AppSheet folder, or add --skip-missing-photos to import without them (a later run adds them).');
    process.exitCode = 1;
    return;
  }
  // Fail now, not halfway through, if photos can't be uploaded.
  if (!dryRun && pending.some((x) => x.local)) storageConfig();

  let uploaded = 0;
  const upload = async (folder: string, todo: Todo[]) => {
    const out: ({ farmId: string; url: string; source: PhotoSource; caption?: string; sortOrder: number } & ExifMeta)[] = [];
    for (const x of todo) {
      if (!x.local) continue;
      uploaded++;
      if (dryRun) continue;
      const ext = extname(x.local).toLowerCase();
      const bytes = readFileSync(x.local);
      const url = await uploadPhoto(farmId, folder, photoFileName(x.stem, x.i, ext, x.photo.caption), bytes, IMAGE_TYPES[ext] ?? 'image/jpeg');
      out.push({ farmId, url, source: PhotoSource.SUPABASE, caption: x.photo.caption, sortOrder: x.i, ...exifFromJpeg(bytes) });
    }
    return out;
  };

  const crops = await cropResolver(prisma, farmId, dryRun);
  // Rows someone edited in the new app (updatedBy set) keep their edits.
  const stats = { trees: [0, 0, 0], checks: [0, 0, 0], plantings: [0, 0, 0] }; // added, updated, unchanged

  // Trees first: checks point at them.
  const treeIds = new Map<string, bigint>(doneT.map((t) => [t.clientId as string, t.id]));
  for (const [i, t] of plan.trees.entries()) {
    const data = { tag: t.tag, cropId: await crops.resolve(t.cropName), zoneId: t.zoneId, taggedDate: t.taggedDate, health: t.health, notes: t.notes };
    const old = oldTrees.get(t.clientId);
    if (!old) {
      const id = dryRun ? BigInt(-1 - i) : (await prisma.tree.create({ data: { farmId, ...data, clientId: t.clientId } })).id;
      treeIds.set(t.clientId, id);
      stats.trees[0]++;
      continue;
    }
    const diff = changes(old, data);
    if (isEmpty(diff) || old.updatedBy) stats.trees[2]++;
    else {
      stats.trees[1]++;
      if (!dryRun) await prisma.tree.update({ where: { id: old.id }, data: { ...diff, version: { increment: 1 } } });
    }
  }

  for (const c of plan.checks) {
    const old = oldChecks.get(c.clientId);
    const photos = await upload('tree-checks/appsheet', checkPhotos.get(c.clientId) as Todo[]);
    if (!old) {
      stats.checks[0]++;
      if (!dryRun) {
        await prisma.treeCheck.create({
          data: {
            farmId, treeId: treeIds.get(c.treeClientId) as bigint, checkDate: c.checkDate, notes: c.notes, clientId: c.clientId,
            photos: photos.length ? { create: photos } : undefined,
          },
        });
      }
      continue;
    }
    const diff = changes(old, { checkDate: c.checkDate, notes: c.notes });
    if (isEmpty(diff)) stats.checks[2]++;
    else stats.checks[1]++;
    if (!dryRun && (!isEmpty(diff) || photos.length)) {
      await prisma.treeCheck.update({ where: { id: old.id }, data: { ...diff, photos: photos.length ? { create: photos } : undefined } });
    }
  }

  for (const p of plan.plantings) {
    const old = oldPlantings.get(p.clientId);
    const data = {
      cropId: await crops.resolve(p.cropName), zoneId: p.zoneId, sowDate: p.sowDate, method: p.method, status: p.status,
      seedKg: p.seedKg, saplings: p.saplings, notes: p.notes,
    };
    const photos = await upload('plantings/appsheet', plantingPhotos.get(p.clientId) as Todo[]);
    if (!old) {
      stats.plantings[0]++;
      if (!dryRun) {
        await prisma.planting.create({ data: { farmId, ...data, clientId: p.clientId, photos: photos.length ? { create: photos } : undefined } });
      }
      continue;
    }
    const diff = old.updatedBy ? {} : changes(old, data);
    if (isEmpty(diff)) stats.plantings[2]++;
    else stats.plantings[1]++;
    if (!dryRun && (!isEmpty(diff) || photos.length)) {
      await prisma.planting.update({ where: { id: old.id }, data: { ...diff, version: { increment: 1 }, photos: photos.length ? { create: photos } : undefined } });
    }
  }

  const line = (what: string, [a, u, k]: number[]) =>
    `✓ ${what}: ${dryRun ? 'would add' : 'added'} ${a}, ${dryRun ? 'would update' : 'updated'} ${u}, ${k} unchanged or edited in the app.`;
  console.log(line('Trees', stats.trees));
  console.log(line('Tree checks', stats.checks));
  console.log(line('Plantings', stats.plantings));
  console.log(`  Photos: ${uploaded} ${dryRun ? 'to upload' : 'uploaded'}, ${missing.length} not found in --images.`);
  if (crops.created.length) console.log(`  New crops: ${[...new Set(crops.created)].join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
