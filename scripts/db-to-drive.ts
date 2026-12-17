/**
 * Puts this month's encrypted database dump in the farm's Google Drive
 * (`Database_Backups`), once a month, through the same Apps Script web app
 * as the photos (scripts/drive-copy/Code.gs). Run by the nightly "Backup"
 * workflow after the dump: the first night of a month with no copy yet
 * uploads it, every other night finds this month's and does nothing, so a
 * missed night is made up the next. The file is the same GPG-encrypted dump
 * as the workflow artifact (BACKUP_PASSPHRASE); Drive keeps it for good.
 *
 *   DRIVE_COPY_URL=… DRIVE_COPY_SECRET=… npm run backup:to-drive -- db-2026-12-17.dump.gpg
 *
 * Public repository: prints yes/no and sizes only.
 */
import { readFileSync } from 'node:fs';
import { BACKUP_FOLDER, backupName, dumpDay, hasMonth } from './backup/drive-backup';

async function main() {
  const file = process.argv[2];
  const url = process.env.DRIVE_COPY_URL;
  const secret = process.env.DRIVE_COPY_SECRET;
  if (!url || !secret) {
    console.log('Drive copy is not set up (DRIVE_COPY_URL, DRIVE_COPY_SECRET): skipped.');
    return;
  }
  const day = file ? dumpDay(file) : null;
  if (!file || !day) throw new Error('Give the dump file: db-YYYY-MM-DD.dump.gpg');

  const call = async (body: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret, folder: BACKUP_FOLDER, ...body }) });
    const out = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as { ok: boolean; error?: string; names?: string[] };
    if (!out.ok) throw new Error(`Drive copy refused: ${out.error ?? 'unknown'} (is the latest Code.gs deployed?)`);
    return out;
  };

  const { names = [] } = await call({ action: 'list' });
  if (hasMonth(names, day.slice(0, 7))) {
    console.log(`Drive already has a database copy for ${day.slice(0, 7)}.`);
    return;
  }
  const bytes = readFileSync(file);
  await call({ name: backupName(day), type: 'application/octet-stream', data: bytes.toString('base64') });
  console.log(`Saved this month's database copy to Drive (${Math.round(bytes.length / 1024)} KB).`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
