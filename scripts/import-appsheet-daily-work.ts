/**
 * One-time import of the AppSheet "Daily Work" tab (and its "Photos" tab)
 * into the work log.
 *
 *   npm run import:daily-work -- --file "<path>/Kota Farm Activities (2026).xlsx" \
 *     --images "<Google Drive folder with the *_Images folders>" [--farm kovana] [--dry-run] [--skip-missing-photos]
 *
 * Run `npm run prisma:deploy && npm run prisma:seed` first (zones and
 * activity types). Uses DATABASE_URL and, for photos, SUPABASE_URL +
 * SUPABASE_SERVICE_ROLE_KEY + SUPABASE_STORAGE_BUCKET.
 *
 * - Safe to re-run, and run daily as a sync: each row is saved with clientId
 *   "appsheet:daily:<ID>"; later runs update entries whose date, description
 *   or categories/zones changed in AppSheet (hours typed in the app are kept
 *   unless the lines change) and add photos added since.
 * - Multi-select Category × Zone become one line each, with 0 people ×
 *   0 hours (AppSheet never recorded labour), so reports stay honest.
 * - The description (bullet list) is kept word for word.
 * - Photos from the Photo column and the Photos tab are uploaded to
 *   <farmId>/activities/appsheet/<ID>-<n>.<ext>.
 * - Stops before writing anything if a category or zone has no match, or
 *   a photo file is missing (unless --skip-missing-photos).
 * - --dry-run prints what would happen and writes nothing.
 */
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import 'dotenv/config';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { readTab } from './import/appsheet';
import { nameIndex, planDailyWork } from './import/daily-work';
import { exifFromJpeg } from './import/exif';
import { IMAGE_TYPES, arg, filesByName, storageConfig, uploadPhoto } from './import/files';
import { changes, hasPhoto, isEmpty, photoFileName, sameLines } from './import/sync';

const prisma = new PrismaClient();

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Usage: npm run import:daily-work -- --file <workbook.xlsx> [--images <folder>] [--farm kovana] [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const slug = arg('farm') ?? 'kovana';
  const files = filesByName(arg('images'));

  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run npm run prisma:seed first`);

  const [rows, photoRows, types, zones, existing] = await Promise.all([
    readTab(file, 'Daily Work'),
    readTab(file, 'Photos'),
    prisma.activityType.findMany({ where: { farmId: farm.id }, select: { id: true, name: true } }),
    prisma.zone.findMany({ where: { farmId: farm.id }, select: { id: true, name: true } }),
    prisma.activity.findMany({
      where: { farmId: farm.id, clientId: { startsWith: 'appsheet:daily:' } },
      select: {
        id: true, clientId: true, activityDate: true, description: true,
        lines: { orderBy: { sortOrder: 'asc' }, select: { activityTypeId: true, zoneId: true } },
        photos: { select: { url: true } },
      },
    }),
  ]);
  const plan = planDailyWork(rows, photoRows, nameIndex(types), nameIndex(zones));
  const byClientId = new Map(existing.map((a) => [a.clientId as string, a]));

  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${rows.length} Daily Work rows, ${photoRows.length} Photos rows, ${files.size} photo files found.`);
  if (plan.unknownTypes.length || plan.unknownZones.length) {
    console.log(`✗ No match for categories [${plan.unknownTypes.join(', ')}] / zones [${plan.unknownZones.join(', ')}]. Run npm run prisma:seed, then try again.`);
    process.exitCode = 1;
    return;
  }

  // Photos not saved yet: for new entries, and ones added in AppSheet later.
  const savedUrls = (clientId: string) => byClientId.get(clientId)?.photos.map((p) => p.url) ?? [];
  const pending = plan.entries.flatMap((e) =>
    e.photos
      .map((path, i) => ({ e, path, i, local: files.get(basename(path)) }))
      .filter((x) => !x.local || !hasPhoto(savedUrls(e.clientId), photoFileName(e.appSheetId, x.i, extname(x.local).toLowerCase()))),
  );
  const missing = pending.filter((x) => !x.local).map((x) => x.path);
  if (missing.length && !dryRun && !process.argv.includes('--skip-missing-photos')) {
    console.log(`✗ ${missing.length} photos not found in --images (e.g. ${missing.slice(0, 3).join(', ')}).`);
    console.log('  Point --images at the AppSheet folder, or add --skip-missing-photos to import without them (a later run adds them).');
    process.exitCode = 1;
    return;
  }
  // Fail now, not halfway through, if photos can't be uploaded.
  if (!dryRun && pending.some((x) => x.local)) storageConfig();

  const stats = { created: 0, updated: 0, unchanged: 0, photos: 0 };
  for (const e of plan.entries) {
    const lines = e.lines.map((l, i) => ({ ...l, workerCount: 0, hoursEach: 0, sortOrder: i }));
    let current = byClientId.get(e.clientId);
    if (!current) {
      stats.created++;
      if (!dryRun) {
        const created = await prisma.activity.create({
          data: { farmId: farm.id, activityDate: e.activityDate, description: e.description, clientId: e.clientId, lines: { create: lines } },
        });
        current = { id: created.id, clientId: e.clientId, activityDate: e.activityDate, description: e.description, lines: e.lines, photos: [] };
      }
    } else {
      const diff = changes(current, { activityDate: e.activityDate, description: e.description });
      const relines = !sameLines(current.lines, e.lines);
      if (isEmpty(diff) && !relines) stats.unchanged++;
      else {
        stats.updated++;
        if (!dryRun) {
          await prisma.activity.update({
            where: { id: current.id },
            data: { ...diff, version: { increment: 1 }, lines: relines ? { deleteMany: {}, create: lines } : undefined },
          });
        }
      }
    }
    for (const x of pending.filter((p) => p.e === e && p.local)) {
      stats.photos++;
      if (dryRun || !current) continue;
      const local = x.local as string;
      const ext = extname(local).toLowerCase();
      const bytes = readFileSync(local);
      const url = await uploadPhoto(farm.id, 'activities/appsheet', photoFileName(e.appSheetId, x.i, ext), bytes, IMAGE_TYPES[ext] ?? 'image/jpeg');
      await prisma.activityPhoto.create({ data: { activityId: current.id, url, source: PhotoSource.SUPABASE, sortOrder: x.i, ...exifFromJpeg(bytes) } });
    }
  }

  const would = dryRun ? 'Would add' : 'Added';
  console.log(`✓ ${would} ${stats.created} entries, ${dryRun ? 'would update' : 'updated'} ${stats.updated} changed in AppSheet, ${stats.unchanged} unchanged.`);
  console.log(`  Photos: ${stats.photos} ${dryRun ? 'to upload' : 'uploaded'}, ${missing.length} not found in --images.`);
  if (plan.orphanPhotos.length) console.log(`  ${plan.orphanPhotos.length} Photos-tab rows point at no Daily Work row (skipped).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
