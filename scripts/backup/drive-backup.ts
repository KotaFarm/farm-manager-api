/**
 * Monthly database copy in the farm's Google Drive (Gagan, Dec 2026: "its
 * important data"). GitHub keeps the nightly dumps 30 days; one encrypted
 * dump a month also goes to the `Database_Backups` folder next to the
 * AppSheet photo folders and stays there. Pure helpers; the I/O is in
 * scripts/db-to-drive.ts.
 */

/** The Drive folder (inside ROOT_FOLDER_ID), the same name as `BACKUP_FOLDER` in scripts/drive-copy/Code.gs. */
export const BACKUP_FOLDER = 'Database_Backups';

/** "Kovana db 2026-12-17.dump.gpg" (the dump's UTC day, as the workflow names it). Code.gs accepts only this shape. */
export function backupName(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Not a day: ${day}`);
  return `Kovana db ${day}.dump.gpg`;
}

/** The day in a workflow dump's file name ("db-2026-12-17.dump.gpg"), or null. */
export function dumpDay(file: string): string | null {
  return /(?:^|\/)db-(\d{4}-\d{2}-\d{2})\.dump\.gpg$/.exec(file)?.[1] ?? null;
}

/** True when the folder already has a copy from that month (`YYYY-MM`): one a month is enough. */
export function hasMonth(names: string[], month: string): boolean {
  return names.some((n) => n.startsWith(`Kovana db ${month}-`));
}
