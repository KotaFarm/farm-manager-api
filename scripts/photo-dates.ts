/**
 * Fill in when and where stored photos were taken, from each original's
 * EXIF (scripts/import/exif.ts). Only photos in our storage whose date is
 * still unknown; never changes a date already set. Safe to run again.
 *
 *   npm run photos:dates -- [--days 3] [--dry-run]
 *
 * Without --days it looks at every such photo. Uses DATABASE_URL,
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. This repository is public:
 * prints counts only. GitHub Actions → "Tools (run by hand)" → photo-dates runs it.
 */
import 'dotenv/config';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { exifFromJpeg } from './import/exif';
import { arg, storageConfig } from './import/files';

const prisma = new PrismaClient();
/** EXIF sits at the start of a JPEG; this much is plenty. */
const HEAD_BYTES = 256 * 1024;

type Table = 'activityPhoto' | 'harvestPhoto' | 'photo';
const TABLES: Table[] = ['activityPhoto', 'harvestPhoto', 'photo'];

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const days = arg('days');
  const since = days ? new Date(Date.now() - Number(days) * 86_400_000) : undefined;
  const { base, key, bucket } = storageConfig();
  const prefix = `${base}/storage/v1/object/public/${bucket}/`;

  const head = async (url: string): Promise<Buffer | null> => {
    if (!url.startsWith(prefix)) return null;
    const res = await fetch(`${base}/storage/v1/object/authenticated/${bucket}/${url.slice(prefix.length)}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `bytes=0-${HEAD_BYTES - 1}` },
    });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  };

  for (const table of TABLES) {
    // The three photo tables share these columns; Prisma types each delegate separately.
    const model = prisma[table] as unknown as {
      findMany(a: object): Promise<{ id: bigint; url: string }[]>;
      update(a: object): Promise<unknown>;
    };
    const rows = await model.findMany({
      where: { takenAt: null, source: PhotoSource.SUPABASE, ...(since ? { createdAt: { gte: since } } : {}) },
      select: { id: true, url: true },
      orderBy: { id: 'asc' },
    });
    const stats = { checked: rows.length, dated: 0, placed: 0, noExif: 0, unreadable: 0 };
    const queue = [...rows];
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const bytes = await head(row.url).catch(() => null);
        if (!bytes) {
          stats.unreadable++;
          continue;
        }
        const meta = exifFromJpeg(bytes);
        if (!meta.takenAt && meta.latitude === null) {
          stats.noExif++;
          continue;
        }
        if (meta.takenAt) stats.dated++;
        if (meta.latitude !== null) stats.placed++;
        if (!dryRun) await model.update({ where: { id: row.id }, data: meta });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    console.log(
      `${table}: ${stats.checked} without a date; ${dryRun ? 'would date' : 'dated'} ${stats.dated}, with a place ${stats.placed}; ` +
        `no date in the photo ${stats.noExif}; could not read ${stats.unreadable}`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
