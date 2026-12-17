/**
 * Replace the AppSheet camera originals in our bucket (3-7 MB each) with
 * app-size copies (1600 px long side, like photos taken in the app), to keep
 * Supabase storage under the free plan's 1 GB. Gagan agreed, Dec 2026.
 *
 *   GOOGLE_SERVICE_ACCOUNT_JSON=… SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… \
 *     npm run photos:shrink-appsheet -- --images <Drive folder id> [--dry-run]
 *
 * A file is replaced only when the AppSheet Drive folder holds a file with
 * exactly the same bytes (same MD5), so the full-size photo stays in Drive.
 * The copy is made from the Drive file (Drive downloads cost no Supabase
 * egress), checked against the MD5 again, and written over the same path, so
 * database links and the `sizes/` copies stay as they are. Files not in
 * Drive, not JPEG, or already small are left alone and counted. Safe to run
 * again: a replaced file is small and is skipped next time.
 * Public repository: prints counts only. GitHub Actions → "Tools (run by hand)" → shrink-appsheet-photos.
 */
import { createHash } from 'node:crypto';
import { Drive, driveToken, type ServiceAccount } from './import/drive';
import { arg, storageConfig } from './import/files';
import { md5Of, planShrink, SHRINK_MAX_SIDE, SHRINK_QUALITY, type StoredFile } from './import/shrink';

const AT_ONCE = 4;

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const images = arg('images');
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!images || !raw) throw new Error('Usage: GOOGLE_SERVICE_ACCOUNT_JSON=… npm run photos:shrink-appsheet -- --images <Drive folder id> [--dry-run]');
  const { base, key, bucket } = storageConfig();
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  /** Every file under `prefix`, with size and eTag (folders have no id). */
  const list = async (prefix: string): Promise<StoredFile[]> => {
    const out: StoredFile[] = [];
    for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${base}/storage/v1/object/list/${bucket}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!res.ok) throw new Error(`Listing failed (${res.status})`);
      const page = (await res.json()) as { name: string; id: string | null; metadata?: { size?: number; eTag?: string } }[];
      for (const item of page) {
        const path = prefix ? `${prefix}/${item.name}` : item.name;
        if (!prefix && item.name === 'sizes') continue;
        if (item.id) out.push({ path, size: item.metadata?.size ?? 0, eTag: item.metadata?.eTag ?? '' });
        else out.push(...(await list(path)));
      }
      if (page.length < 1000) return out;
    }
  };

  const drive = new Drive(await driveToken(JSON.parse(raw) as ServiceAccount));
  const [stored, driveFiles] = await Promise.all([list(''), drive.listTree(images)]);
  const plan = planShrink(stored, driveFiles);
  const appsheet = plan.todo.length + plan.alreadySmall + plan.notJpeg + plan.notInDrive.length;
  const before = plan.todo.reduce((n, t) => n + t.file.size, 0);
  console.log(
    `${appsheet} AppSheet photos in storage: ${plan.todo.length} to shrink (${(before / 1e6).toFixed(1)} MB), ` +
      `${plan.alreadySmall} already small, ${plan.notJpeg} not JPEG, ${plan.notInDrive.length} not found in Drive (left as they are).`,
  );
  if (dryRun) return;

  const { default: sharp } = await import('sharp');
  const stats = { replaced: 0, after: 0, changedInDrive: 0, notSmaller: 0, failed: 0 };
  const queue = [...plan.todo];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        const original = await drive.download({ id: t.driveId, mimeType: 'image/jpeg' });
        if (createHash('md5').update(original).digest('hex') !== md5Of(t.file.eTag)) {
          stats.changedInDrive++;
          continue;
        }
        const small = await sharp(original, { failOn: 'none' })
          .rotate()
          .resize({ width: SHRINK_MAX_SIDE, height: SHRINK_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: SHRINK_QUALITY, mozjpeg: true })
          .toBuffer();
        if (small.length >= t.file.size) {
          stats.notSmaller++;
          continue;
        }
        const res = await fetch(`${base}/storage/v1/object/${bucket}/${encodeURI(t.file.path)}`, {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
          body: new Uint8Array(small),
        });
        if (!res.ok) throw new Error(String(res.status));
        stats.replaced++;
        stats.after += small.length;
      } catch {
        stats.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  console.log(
    `Replaced ${stats.replaced} (now ${(stats.after / 1e6).toFixed(1)} MB); ${stats.changedInDrive} changed in Drive since import, ` +
      `${stats.notSmaller} not smaller, ${stats.failed} failed (all left as they were).`,
  );
  if (stats.failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
