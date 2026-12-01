/**
 * One-time import of the AppSheet Harvest tab into the database.
 *
 *   npm run import:harvests -- --file "<path>/Kota Farm Activities (2026).xlsx" \
 *     [--images "<Google Drive folder with the *_Images folders>"] [--farm kovana] [--dry-run]
 *
 * Run `npm run prisma:deploy && npm run prisma:seed` first (crops and their
 * Hindi names). Uses DATABASE_URL (direct connection, port 5432) and, for
 * photos, SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + SUPABASE_STORAGE_BUCKET.
 *
 * - Safe to re-run: each row is saved with clientId "appsheet:harvest:<ID>"
 *   and skipped next time. A harvest imported earlier by the old script
 *   (same date, crop and weight, no clientId) is adopted, not duplicated.
 * - Crops: AppSheet crop IDs ("17", "9bab5d3c") are looked up in the Crops
 *   tab, then matched to our crops by name or alias. Unknown crops are created.
 * - Photos: AppSheet photo files are read from --images and uploaded to our
 *   photo storage; Drive links are downloaded and uploaded too (kept as a
 *   Drive link if Drive won't share the file). "paste link", bare iPhone
 *   file names and blanks are skipped.
 * - --dry-run prints what would happen and writes nothing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import 'dotenv/config';
import { PhotoSource, PrismaClient } from '@prisma/client';
import {
  GRADES,
  appSheetImagePath,
  cropIndex,
  cropNameFor,
  cropsByAppSheetId,
  driveFileId,
  matchCrop,
  parseDate,
  readTab,
  splitCropName,
  text,
} from './import/appsheet';

const prisma = new PrismaClient();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Every file under a folder, by file name (AppSheet names are unique). */
function filesByName(dir: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!dir) return out;
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(name, p);
    }
  };
  walk(dir);
  return out;
}

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/heic' };

async function upload(farmId: string, name: string, bytes: Buffer, contentType: string): Promise<string> {
  const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
  if (!base || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to upload photos');
  const path = `${farmId}/harvests/appsheet/${name}`;
  const res = await fetch(`${base}/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': contentType, 'x-upsert': 'true' },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) throw new Error(`Photo upload failed (${res.status}): ${await res.text()}`);
  return `${base}/storage/v1/object/public/${bucket}/${path}`;
}

/** A Drive file's bytes, if it's shared with "anyone with the link". */
async function fromDrive(id: string): Promise<{ bytes: Buffer; type: string } | null> {
  try {
    const res = await fetch(`https://drive.google.com/uc?export=download&id=${id}`);
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.startsWith('image/')) return null;
    return { bytes: Buffer.from(await res.arrayBuffer()), type };
  } catch {
    return null;
  }
}

type PhotoPlan =
  | { kind: 'file'; path: string }
  | { kind: 'drive'; id: string }
  | { kind: 'none'; why: string };

function photoPlan(row: Record<string, unknown>, files: Map<string, string>): PhotoPlan {
  const cell = row['Photo URL'] as never;
  const thumb = row['Photo Thumbnail'] as never;
  const appsheet = appSheetImagePath(cell);
  if (appsheet) {
    const local = files.get(basename(appsheet));
    if (local) return { kind: 'file', path: local };
  }
  const id = driveFileId(cell) ?? driveFileId(thumb);
  if (id) return { kind: 'drive', id };
  if (appsheet) return { kind: 'none', why: 'AppSheet photo not found in --images' };
  const s = text(cell);
  return { kind: 'none', why: !s ? 'no photo' : s === 'paste link' ? '"paste link"' : 'bare file name' };
}

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Usage: npm run import:harvests -- --file <workbook.xlsx> [--images <folder>] [--farm kovana] [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const slug = arg('farm') ?? 'kovana';
  const files = filesByName(arg('images'));

  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run npm run prisma:seed first`);

  const [harvestRows, cropRows, crops, existing] = await Promise.all([
    readTab(file, 'Harvest'),
    readTab(file, 'Crops'),
    prisma.crop.findMany({ where: { farmId: farm.id }, include: { aliases: true } }),
    prisma.harvest.findMany({ where: { farmId: farm.id }, select: { id: true, clientId: true, cropId: true, harvestDate: true, weightKg: true } }),
  ]);
  const byAppSheetId = cropsByAppSheetId(cropRows);
  const index = cropIndex(crops);
  const done = new Set(existing.map((h) => h.clientId).filter(Boolean));
  const orphans = existing.filter((h) => !h.clientId);

  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${harvestRows.length} AppSheet harvests, ${files.size} photo files found.`);
  const stats = { imported: 0, adopted: 0, skipped: 0, newCrops: [] as string[], photos: { uploaded: 0, driveLink: 0, none: {} as Record<string, number> } };

  for (const row of harvestRows) {
    const appSheetId = text(row['ID']);
    const clientId = `appsheet:harvest:${appSheetId}`;
    if (!appSheetId) throw new Error(`A Harvest row has no ID: ${JSON.stringify(row)}`);
    if (done.has(clientId)) {
      stats.skipped++;
      continue;
    }

    const cropName = cropNameFor(row['Crop'], byAppSheetId);
    let cropId = matchCrop(cropName, index);
    if (!cropId) {
      const { name, alias } = splitCropName(cropName);
      stats.newCrops.push(name);
      if (dryRun) cropId = -1n;
      else {
        const created = await prisma.crop.create({
          data: { farmId: farm.id, name, aliases: alias ? { create: { alias } } : undefined },
        });
        cropId = created.id;
      }
      index.set(name.toLowerCase(), cropId);
      if (alias) index.set(alias.toLowerCase(), cropId);
    }

    const harvestDate = parseDate(row['Date']);
    const weightKg = Math.round(Number(row['Weight (kg)']) * 100) / 100;
    if (!(weightKg > 0)) throw new Error(`Row ${appSheetId}: bad weight "${text(row['Weight (kg)'])}"`);
    const quality = GRADES[text(row['Crop Quality/Grade']).toLowerCase()];
    const notes = text(row['Notes']) || undefined;

    // Imported before by the old script (no clientId)? Adopt it.
    const orphan = orphans.find(
      (h) => h.cropId === cropId && +h.harvestDate === +harvestDate && Number(h.weightKg) === weightKg,
    );
    if (orphan) {
      orphans.splice(orphans.indexOf(orphan), 1);
      if (!dryRun) await prisma.harvest.update({ where: { id: orphan.id }, data: { clientId } });
      stats.adopted++;
      continue;
    }

    const plan = photoPlan(row, files);
    let photo: { url: string; source: PhotoSource } | null = null;
    if (plan.kind === 'none') stats.photos.none[plan.why] = (stats.photos.none[plan.why] ?? 0) + 1;
    else if (dryRun) stats.photos.uploaded++;
    else if (plan.kind === 'file') {
      const ext = extname(plan.path).toLowerCase();
      const url = await upload(farm.id, `${appSheetId}${ext}`, readFileSync(plan.path), TYPES[ext] ?? 'image/jpeg');
      photo = { url, source: PhotoSource.SUPABASE };
      stats.photos.uploaded++;
    } else {
      const got = await fromDrive(plan.id);
      if (got) {
        const ext = got.type === 'image/png' ? '.png' : '.jpg';
        photo = { url: await upload(farm.id, `${appSheetId}${ext}`, got.bytes, got.type), source: PhotoSource.SUPABASE };
        stats.photos.uploaded++;
      } else {
        photo = { url: `https://drive.google.com/file/d/${plan.id}/view`, source: PhotoSource.GOOGLE_DRIVE };
        stats.photos.driveLink++;
      }
    }

    if (!dryRun) {
      await prisma.harvest.create({
        data: {
          farmId: farm.id, cropId, harvestDate, weightKg, quality, notes, clientId,
          photos: photo ? { create: [{ ...photo, sortOrder: 0 }] } : undefined,
        },
      });
    }
    stats.imported++;
  }

  const unique = [...new Set(stats.newCrops)];
  console.log(`✓ ${dryRun ? 'Would import' : 'Imported'} ${stats.imported} harvests, adopted ${stats.adopted} from the old import, skipped ${stats.skipped} already imported.`);
  console.log(`  Photos: ${stats.photos.uploaded} ${dryRun ? 'to upload' : 'uploaded'}, ${stats.photos.driveLink} kept as Drive links. Without photo: ${JSON.stringify(stats.photos.none)}`);
  if (unique.length) {
    console.log(`  New crops: ${unique.join(', ')}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
