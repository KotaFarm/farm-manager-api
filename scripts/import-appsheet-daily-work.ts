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
 * - Safe to re-run: each row is saved with clientId "appsheet:daily:<ID>"
 *   and skipped next time.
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
import { IMAGE_TYPES, arg, filesByName, storageConfig, uploadPhoto } from './import/files';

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
    prisma.activity.findMany({ where: { farmId: farm.id, clientId: { startsWith: 'appsheet:daily:' } }, select: { clientId: true } }),
  ]);
  const plan = planDailyWork(rows, photoRows, nameIndex(types), nameIndex(zones));
  const done = new Set(existing.map((a) => a.clientId));

  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${rows.length} Daily Work rows, ${photoRows.length} Photos rows, ${files.size} photo files found.`);
  if (plan.unknownTypes.length || plan.unknownZones.length) {
    console.log(`✗ No match for categories [${plan.unknownTypes.join(', ')}] / zones [${plan.unknownZones.join(', ')}]. Run npm run prisma:seed, then try again.`);
    process.exitCode = 1;
    return;
  }

  const todo = plan.entries.filter((e) => !done.has(e.clientId));
  // Re-runs skip imported entries, so a photo missed now is never added later:
  // check them all before writing anything.
  const missing = todo.flatMap((e) => e.photos).filter((p) => !files.has(basename(p)));
  if (missing.length && !dryRun && !process.argv.includes('--skip-missing-photos')) {
    console.log(`✗ ${missing.length} photos not found in --images (e.g. ${missing.slice(0, 3).join(', ')}).`);
    console.log('  Point --images at the AppSheet folder, or add --skip-missing-photos to import without them.');
    process.exitCode = 1;
    return;
  }
  // Fail now, not halfway through, if photos can't be uploaded.
  if (!dryRun && files.size) storageConfig();
  let uploaded = 0;
  let lines = 0;
  for (const e of todo) {
    const photos: { url: string; source: PhotoSource; sortOrder: number }[] = [];
    for (const [i, p] of e.photos.entries()) {
      const local = files.get(basename(p));
      if (!local) continue;
      const ext = extname(local).toLowerCase();
      if (!dryRun) {
        const url = await uploadPhoto(farm.id, 'activities/appsheet', `${e.appSheetId}-${i + 1}${ext}`, readFileSync(local), IMAGE_TYPES[ext] ?? 'image/jpeg');
        photos.push({ url, source: PhotoSource.SUPABASE, sortOrder: i });
      }
      uploaded++;
    }
    if (!dryRun) {
      await prisma.activity.create({
        data: {
          farmId: farm.id,
          activityDate: e.activityDate,
          description: e.description,
          clientId: e.clientId,
          lines: { create: e.lines.map((l, i) => ({ ...l, workerCount: 0, hoursEach: 0, sortOrder: i })) },
          photos: photos.length ? { create: photos } : undefined,
        },
      });
    }
    lines += e.lines.length;
  }

  console.log(`✓ ${dryRun ? 'Would import' : 'Imported'} ${todo.length} entries (${lines} lines), skipped ${plan.entries.length - todo.length} already imported.`);
  console.log(`  Photos: ${uploaded} ${dryRun ? 'to upload' : 'uploaded'}, ${missing.length} not found in --images.`);
  if (missing.length) console.log(`  Missing: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''}`);
  if (plan.orphanPhotos.length) console.log(`  ${plan.orphanPhotos.length} Photos-tab rows point at no Daily Work row (skipped).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
