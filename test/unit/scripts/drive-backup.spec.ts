import { describe, expect, it } from 'vitest';
import { BACKUP_FOLDER, backupName, dumpDay, hasMonth } from '../../../scripts/backup/drive-backup';
import { readFileSync } from 'node:fs';

describe('monthly database copy in Drive', () => {
  it('names the copy by its day, in the one shape Code.gs accepts', () => {
    expect(backupName('2026-12-17')).toBe('Kovana db 2026-12-17.dump.gpg');
    expect(() => backupName('17/12/2026')).toThrow('Not a day');
    const gs = readFileSync('scripts/drive-copy/Code.gs', 'utf8');
    const pattern = /var BACKUP_NAME = \/(.+)\/;/.exec(gs)![1];
    expect(new RegExp(pattern).test(backupName('2026-12-17'))).toBe(true);
    expect(gs).toContain(`var BACKUP_FOLDER = '${BACKUP_FOLDER}';`);
  });

  it("reads the day from the workflow's dump name", () => {
    expect(dumpDay('db-2026-12-17.dump.gpg')).toBe('2026-12-17');
    expect(dumpDay('/tmp/x/db-2026-01-02.dump.gpg')).toBe('2026-01-02');
    expect(dumpDay('db-backup.dump.gpg')).toBeNull();
  });

  it('keeps one copy a month', () => {
    const names = ['Kovana db 2026-11-01.dump.gpg', 'Kovana db 2026-12-01.dump.gpg'];
    expect(hasMonth(names, '2026-12')).toBe(true);
    expect(hasMonth(names, '2027-01')).toBe(false);
    expect(hasMonth([], '2026-12')).toBe(false);
  });
});
