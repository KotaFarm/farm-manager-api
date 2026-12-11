/**
 * Import (and daily sync) of the farm's expense Google Sheet, tab "Expense".
 *
 *   npm run import:expenses -- --file <expense sheet .xlsx> [--images <Expense_Images folder>] [--farm kovana] [--dry-run]
 *
 * Uses DATABASE_URL (and SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for bills).
 * The sheet stays the place people type in; this only reads it:
 * - Each sheet row is keyed "sheet:expense:<row number>". New rows are added,
 *   rows changed in the sheet are updated, rows edited in the app
 *   (updatedBy set) are left alone, and copied rows that are no longer in
 *   the sheet are deleted (never when that would remove more than a fifth
 *   of them: a broken download must not wipe the list).
 * - Bills: an AppSheet photo ("Expense_Images/…jpg") found under --images is
 *   shrunk to app size (1600 px JPEG, like phone photos) and stored at
 *   <farm>/expenses/appsheet/<name>.jpg; a Google Drive link becomes a
 *   Drive photo row (opened in Drive). Bills missing today are added on a
 *   later run. PDFs stay named in the note.
 * - --dry-run prints what would happen and writes nothing.
 * This repository is public: print counts only, never names, notes or amounts per row.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { PhotoSource, PrismaClient } from '@prisma/client';
import { readTabRows } from './import/appsheet';
import { exifFromJpeg } from './import/exif';
import { SHEET_PREFIX, planExpenses, type PlannedBill } from './import/expenses';
import { arg, filesByName, uploadPhoto } from './import/files';
import { SHRINK_MAX_SIDE, SHRINK_QUALITY } from './import/shrink';
import { changes, hasPhoto, isEmpty } from './import/sync';

const prisma = new PrismaClient();

/** Never delete more than this share of the copied rows in one run. */
const MAX_DELETE_SHARE = 0.2;

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Usage: npm run import:expenses -- --file <sheet.xlsx> [--images <folder>] [--farm kovana] [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const slug = arg('farm') ?? 'kovana';
  const images = filesByName(arg('images'));

  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found`);

  const [rows, existing] = await Promise.all([
    // Only the Expense tab, ever (Gagan, Dec 2026): never Bank Transfer or Roles.
    readTabRows(file, 'Expense'),
    prisma.expense.findMany({
      where: { farmId: farm.id, clientId: { startsWith: SHEET_PREFIX } },
      select: {
        id: true, clientId: true, spentOn: true, amountInr: true, category: true, notes: true, paid: true, updatedBy: true,
        photos: { select: { url: true } },
      },
    }),
  ]);
  const plan = planExpenses(rows);
  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${rows.length} sheet rows → ${plan.expenses.length} expenses.`);
  console.log(`  Left out: ${plan.skipped.cancelled} cancelled, ${plan.skipped.noAmount} without an amount, ${plan.skipped.total} total row(s). ${plan.guessedDates} dated from the row above.`);

  const { default: sharp } = await import('sharp');
  const bills = { added: 0, missing: 0 };
  /** Photo rows for bills this expense doesn't have yet. */
  async function newBills(planned: PlannedBill[], saved: string[], from: number) {
    const out: { url: string; source: PhotoSource; sortOrder: number; takenAt?: Date | null; latitude?: number | null; longitude?: number | null }[] = [];
    for (const b of planned) {
      if (b.driveId) {
        const url = `https://drive.google.com/file/d/${b.driveId}/view`;
        if (!saved.includes(url)) {
          out.push({ url, source: PhotoSource.GOOGLE_DRIVE, sortOrder: from + out.length });
          bills.added++;
        }
        continue;
      }
      const name = `${basename(b.image!, extname(b.image!))}.jpg`;
      if (hasPhoto(saved, name)) continue;
      const local = images.get(basename(b.image!));
      if (!local) {
        bills.missing++;
        continue;
      }
      if (dryRun) {
        bills.added++;
        continue;
      }
      const original = readFileSync(local);
      const small = await sharp(original, { failOn: 'none' })
        .rotate()
        .resize({ width: SHRINK_MAX_SIDE, height: SHRINK_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: SHRINK_QUALITY, mozjpeg: true })
        .toBuffer();
      const url = await uploadPhoto(farm!.id, 'expenses/appsheet', name, small, 'image/jpeg');
      out.push({ url, source: PhotoSource.SUPABASE, sortOrder: from + out.length, ...exifFromJpeg(original) });
      bills.added++;
    }
    return out;
  }

  const stats = { created: 0, updated: 0, kept: 0, deleted: 0 };
  const old = new Map(existing.map((e) => [e.clientId as string, e]));
  for (const e of plan.expenses) {
    const data = { spentOn: e.spentOn, amountInr: e.amountInr, category: e.category, notes: e.notes, paid: e.paid };
    const was = old.get(e.clientId);
    old.delete(e.clientId);
    if (!was) {
      stats.created++;
      const photos = await newBills(e.bills, [], 0);
      if (!dryRun) {
        await prisma.expense.create({
          data: { farmId: farm.id, ...data, clientId: e.clientId, photos: { create: photos.map((p) => ({ farmId: farm.id, ...p })) } },
        });
      }
      continue;
    }
    // Bills added in the sheet later still come, even to rows edited in the app.
    const photos = await newBills(e.bills, was.photos.map((p) => p.url), was.photos.length);
    const diff = was.updatedBy ? {} : changes(was, data);
    if (isEmpty(diff)) stats.kept++;
    else stats.updated++;
    if (!dryRun && (!isEmpty(diff) || photos.length)) {
      await prisma.expense.update({
        where: { id: was.id },
        data: {
          ...diff,
          ...(isEmpty(diff) ? {} : { version: { increment: 1 } }),
          ...(photos.length ? { photos: { create: photos.map((p) => ({ farmId: farm.id, ...p })) } } : {}),
        },
      });
    }
  }

  // Copied rows no longer in the sheet (and not edited in the app) go too.
  const gone = [...old.values()].filter((e) => !e.updatedBy);
  if (gone.length > Math.max(1, existing.length * MAX_DELETE_SHARE)) {
    console.log(`✗ ${gone.length} copied expenses are no longer in the sheet: too many to delete in one run. Check the sheet; nothing deleted.`);
    process.exitCode = 1;
  } else {
    for (const e of gone) {
      stats.deleted++;
      if (!dryRun) {
        await prisma.$transaction([
          prisma.expense.delete({ where: { id: e.id } }),
          prisma.deletion.create({ data: { farmId: farm.id, kind: 'expense', recordId: e.id } }),
        ]);
      }
    }
  }

  const would = (w: string) => (dryRun ? `would ${w}` : `${w.replace(/e?$/, 'ed')}`);
  console.log(`✓ Expenses: ${would('add')} ${stats.created}, ${would('update')} ${stats.updated}, ${would('delete')} ${stats.deleted}, ${stats.kept} unchanged or edited in the app.`);
  console.log(`✓ Bills: ${would('add')} ${bills.added}; ${bills.missing} not in the photo folder yet (added on a later run).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
