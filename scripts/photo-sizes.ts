/**
 * Make the small copies the app shows (400 px tiles, 1280 px WebP for the
 * full-screen viewer) for every photo in our storage that doesn't have them
 * yet, so the first tap on an old photo opens as fast as any other. New
 * photos get both when their first tile is shown (PhotoSizesService). Safe
 * to run again: copies already kept are skipped.
 *
 *   npm run photos:sizes -- [--days 3] [--dry-run]
 *
 * Uses DATABASE_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. This
 * repository is public: prints counts only. GitHub Actions → "Tools (run by hand)" → photo-sizes.
 */
import 'dotenv/config';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { SIZE_SPECS, SIZES_FOLDER, shrinkWithSharp, type PhotoSize } from '../src/modules/uploads/photo-sizes.service';
import { arg, storageConfig } from './import/files';
import { isVideoPath } from '../src/common/utils/videos';

const prisma = new PrismaClient();
const SIZES: PhotoSize[] = ['400', '1280'];
const AT_ONCE = 4;

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const days = arg('days');
  const since = days ? new Date(Date.now() - Number(days) * 86_400_000) : undefined;
  const { base, key, bucket } = storageConfig();
  const prefix = `${base}/storage/v1/object/public/${bucket}/`;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const object = (path: string) => `${base}/storage/v1/object/authenticated/${bucket}/${encodeURI(path)}`;

  const where = { source: PhotoSource.SUPABASE, ...(since ? { createdAt: { gte: since } } : {}) };
  const select = { url: true };
  const [a, h, p] = await Promise.all([
    prisma.activityPhoto.findMany({ where, select }),
    prisma.harvestPhoto.findMany({ where, select }),
    prisma.photo.findMany({ where, select }),
  ]);
  const paths = [...new Set([...a, ...h, ...p].map((r) => r.url).filter((u) => u.startsWith(prefix) && !isVideoPath(u)))].map((u) => decodeURI(u.slice(prefix.length)));

  const stats = { photos: paths.length, made: 0, alreadyKept: 0, unreadable: 0, failed: 0, viewerCopies: 0, viewerBytes: 0 };
  const queue = [...paths];
  const worker = async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      const missing: PhotoSize[] = [];
      for (const size of SIZES) {
        const res = await fetch(object(`${SIZES_FOLDER}/${size}/${path}`), { method: 'HEAD', headers }).catch(() => null);
        if (res?.ok) stats.alreadyKept++;
        else missing.push(size);
      }
      if (!missing.length || dryRun) {
        if (dryRun) stats.made += missing.length;
        continue;
      }
      const res = await fetch(object(path), { headers }).catch(() => null);
      if (!res?.ok) {
        stats.unreadable++;
        continue;
      }
      const original = Buffer.from(await res.arrayBuffer());
      for (const size of missing) {
        try {
          const small = await shrinkWithSharp(original, size);
          const saved = await fetch(`${base}/storage/v1/object/${bucket}/${encodeURI(`${SIZES_FOLDER}/${size}/${path}`)}`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': SIZE_SPECS[size].type, 'x-upsert': 'true', 'Cache-Control': 'max-age=31536000' },
            body: new Uint8Array(small),
          });
          if (!saved.ok) throw new Error(String(saved.status));
          stats.made++;
          if (size === '1280') {
            stats.viewerCopies++;
            stats.viewerBytes += small.length;
          }
        } catch {
          stats.failed++; // e.g. HEIC that sharp can't read: the app shows the original for those
        }
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  const avg = stats.viewerCopies ? `; full-screen copies average ${Math.round(stats.viewerBytes / 1024 / stats.viewerCopies)} KB` : '';
  console.log(
    `${stats.photos} photos; ${dryRun ? 'would make' : 'made'} ${stats.made} copies, ${stats.alreadyKept} already kept; ` +
      `could not read ${stats.unreadable}, could not shrink ${stats.failed}${avg}`,
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
