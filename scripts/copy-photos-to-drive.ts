/**
 * Copy photos taken in the app into the AppSheet Google Drive folders
 * (Daily Work_Images, Harvest_Images, Progress_Images, Plantings_Images), so
 * every farm photo is in Drive like the AppSheet ones (Gagan, Dec 2026).
 * Phones send the full-size original themselves (src/common/utils/drive-copy.ts);
 * this is the fallback for photos whose original didn't make it (older app
 * versions, the phone dropped it): the app-size copy from our storage.
 * Saved as "Kovana app <date> <id>.jpg" through a small Apps Script web app
 * that runs as the farm's Google account (scripts/drive-copy/Code.gs, with
 * the setup steps). Safe to run again: names already in the folder are skipped.
 *
 *   DATABASE_URL=… SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… DRIVE_COPY_URL=… DRIVE_COPY_SECRET=… \
 *     npm run photos:to-drive -- [--days 7] [--dry-run]
 *
 * Each copied photo is read from storage once (~0.6 MB of Supabase egress).
 * Public repository: prints counts only. Runs nightly in "Backup". Photos that
 * fail are a warning (tried again next night); only a broken setup exits 1.
 */
import 'dotenv/config';
import { appendFileSync } from 'node:fs';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { appPhotoPath, driveCopyFarms, driveName, driveStem, stemOf, type DriveFolder } from '../src/common/utils/drive-copy';
import { arg, storageConfig } from './import/files';

const prisma = new PrismaClient();

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const days = Number(arg('days') ?? 7);
  const url = process.env.DRIVE_COPY_URL;
  const secret = process.env.DRIVE_COPY_SECRET;
  if (!url || !secret) {
    console.log('Drive copy is not set up (DRIVE_COPY_URL, DRIVE_COPY_SECRET): skipped. See scripts/drive-copy/Code.gs.');
    return;
  }
  const { base, key, bucket } = storageConfig();
  const since = new Date(Date.now() - days * 86_400_000);
  const where = { source: PhotoSource.SUPABASE, createdAt: { gte: since } };
  const select = { url: true, takenAt: true, createdAt: true };
  // Only the farms whose Drive this is (DRIVE_COPY_FARMS): never the demo farm or another farm's photos.
  const farm = { slug: { in: driveCopyFarms() } };
  const [a, h, p] = await Promise.all([
    prisma.activityPhoto.findMany({ where: { ...where, activity: { farm } }, select }),
    prisma.harvestPhoto.findMany({ where: { ...where, harvest: { farm } }, select }),
    prisma.photo.findMany({ where: { ...where, farm, expenseId: null }, select: { ...select, treeCheckId: true, taskId: true } }), // never bills of expenses
  ]);
  const photos: { url: string; folder: DriveFolder; at: Date }[] = [
    ...a.map((x) => ({ ...x, folder: 'Daily Work_Images' as DriveFolder })),
    ...h.map((x) => ({ ...x, folder: 'Harvest_Images' as DriveFolder })),
    ...p.map((x) => ({ ...x, folder: (x.taskId ? 'Daily Work_Images' : x.treeCheckId ? 'Progress_Images' : 'Plantings_Images') as DriveFolder })),
  ].map((x) => ({ url: x.url, folder: x.folder, at: x.takenAt ?? x.createdAt }));

  const call = async (body: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret, ...body }) });
    const out = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as { ok: boolean; error?: string; names?: string[] };
    if (!out.ok) throw new Error(`Drive copy refused: ${out.error ?? 'unknown'}`);
    return out;
  };

  const stats = { photos: 0, already: 0, copied: 0, failed: 0 };
  const reasons = new Map<string, number>();
  const inDrive = new Map<DriveFolder, Set<string>>();
  for (const photo of photos) {
    const path = appPhotoPath(photo.url, bucket);
    if (!path) continue;
    stats.photos++;
    if (!inDrive.has(photo.folder)) inDrive.set(photo.folder, new Set((await call({ action: 'list', folder: photo.folder })).names?.map(stemOf)));
    const stem = driveStem(path, photo.at);
    const name = driveName(stem, /\.(\w+)$/.exec(path)?.[1]);
    // The phone may have sent the full-size original already (any extension): then skip.
    if (inDrive.get(photo.folder)!.has(stem)) {
      stats.already++;
      continue;
    }
    if (dryRun) {
      stats.copied++;
      continue;
    }
    try {
      const res = await fetch(`${base}/storage/v1/object/authenticated/${bucket}/${encodeURI(path)}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(String(res.status));
      const bytes = Buffer.from(await res.arrayBuffer());
      await call({ folder: photo.folder, name, type: res.headers.get('content-type') ?? 'image/jpeg', data: bytes.toString('base64') });
      inDrive.get(photo.folder)!.add(stem);
      stats.copied++;
    } catch (e) {
      stats.failed++;
      // Our own Apps Script's short answers ("bad name"…) or a storage status: never names or data.
      const why = e instanceof Error ? e.message : String(e);
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    }
  }
  console.log(
    `${stats.photos} app photos from the last ${days} days: ${dryRun ? 'would copy' : 'copied'} ${stats.copied} to Drive, ` +
      `${stats.already} already there, ${stats.failed} failed.`,
  );
  // A photo that failed is tried again every night for --days, and phones send
  // originals themselves, so failed copies are a warning, not a red run (Gagan,
  // Dec 2026: too many failure emails). The "Backup" workflow puts them on the
  // "Kovana app needs attention" issue. Only a broken setup (the folder list
  // refused, no database) still fails, through the catch below.
  if (stats.failed) {
    const list = [...reasons].map(([why, n]) => `${n}× ${why}`).join('; ');
    console.log(`::warning::${stats.failed} photos could not be copied to Drive (${list}). They are tried again each night.`);
  }
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `failed=${stats.failed}\nreasons=${[...reasons.keys()].join('; ').replace(/[\r\n]/g, ' ')}\n`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
