/**
 * Download the AppSheet workbook and photos from Google Drive into a local
 * folder, for the import scripts. Used by the cloud import job
 * (.github/workflows/appsheet-import.yml); works on a laptop too.
 *
 *   GOOGLE_SERVICE_ACCOUNT_JSON='{…}' npm run import:fetch -- \
 *     --sheet <Google Sheet or .xlsx file id> --images <Drive folder id> --out imports/cloud
 *
 * Writes <out>/workbook.xlsx and every image under <out>/images/ (flat, by
 * file name: AppSheet names are unique). Only image files are downloaded.
 * Share the sheet and the folder with the service account's email (Viewer).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Drive, driveToken, type ServiceAccount } from './import/drive';
import { IMAGE_TYPES, arg } from './import/files';

async function main() {
  const sheet = arg('sheet');
  const images = arg('images');
  const out = arg('out') ?? 'imports/cloud';
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!sheet || !raw) throw new Error('Usage: GOOGLE_SERVICE_ACCOUNT_JSON=… npm run import:fetch -- --sheet <id> [--images <folder id>] [--out dir]');
  const drive = new Drive(await driveToken(JSON.parse(raw) as ServiceAccount));

  mkdirSync(join(out, 'images'), { recursive: true });
  const meta = await drive.meta(sheet);
  writeFileSync(join(out, 'workbook.xlsx'), await drive.download(meta));
  console.log(`✓ Workbook saved (${meta.name}).`);

  if (!images) return;
  const files = (await drive.listTree(images)).filter((f) => Object.keys(IMAGE_TYPES).some((ext) => f.name.toLowerCase().endsWith(ext)));
  let done = 0;
  // A few at a time: fast, but gentle on Drive's rate limits.
  const queue = [...files];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        writeFileSync(join(out, 'images', f.name), await drive.download(f));
        if (++done % 100 === 0) console.log(`  ${done}/${files.length} photos…`);
      }
    }),
  );
  console.log(`✓ ${done} photos saved.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
