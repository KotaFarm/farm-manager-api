/**
 * Turns the farm's expense Google Sheet ("Kaushik Farm Expense Report",
 * tab "Expense") into expenses. Pure: no database, no files.
 * scripts/import-expenses.ts does the I/O.
 *
 * The tab is typed by hand, so the planner is forgiving:
 * - amounts like "₹1,26,996.00", "40000/" or "3150+6000+2000=11150";
 * - dates as real dates or text ("Apr/20/2024", "18/02/2025 Shabana a/c",
 *   "14-Sept", "cash"): a missing or unreadable date takes the date of the
 *   nearest row above (the tab is in time order) and the note says so;
 * - categories Farming / Civil / Setup / Consultation / Other, refined by
 *   words in the row (salary, labour, petrol, repair, seeds…);
 * - cancelled rows, rows without an amount and the hand-made total row are
 *   left out.
 * Rows have no ID, so each is keyed by its row number in the sheet
 * (`sheet:expense:<row>`); the sync updates a row in place when it changes.
 */
import { type Cell, type Row, appSheetImagePath, driveFileId, text } from './appsheet';

export const SHEET_PREFIX = 'sheet:expense:';

export type Category =
  | 'labour' | 'seeds' | 'fuel' | 'repair' | 'tools' | 'salary' | 'building' | 'other'
  | 'setup' | 'advice' | 'land' | 'farming';

export interface PlannedBill {
  /** AppSheet path of an uploaded bill ("Expense_Images/122.File.155000.jpg"). */
  image?: string;
  /** A Google Drive file id (older rows link a bill in Drive). */
  driveId?: string;
}

export interface PlannedExpense {
  clientId: string;
  spentOn: Date;
  amountInr: number;
  category: Category;
  notes: string | null;
  paid: boolean;
  bills: PlannedBill[];
}

export interface ExpensePlan {
  expenses: PlannedExpense[];
  /** Rows left out, by reason (counts only: the repo is public). */
  skipped: { cancelled: number; noAmount: number; total: number };
  /** Rows whose date was taken from the row above. */
  guessedDates: number;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DAY_MS = 86_400_000;

function utc(y: number, m: number, d: number): Date | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCDate() === d ? date : null;
}

/** "₹1,26,996.00" · 40000 · "40000/" · "3150+6000+2000=11150" → rupees, or null. */
export function parseAmount(cell: Cell): number | null {
  if (typeof cell === 'number') return cell > 0 ? Math.round(cell * 100) / 100 : null;
  let s = text(cell).replace(/[₹,\s]/g, '').replace(/\/-?$/, '');
  if (s.includes('=')) s = s.slice(s.lastIndexOf('=') + 1);
  const parts = s.split('+');
  if (!parts.every((p) => /^\d+(\.\d+)?$/.test(p))) return null;
  const sum = parts.reduce((a, p) => a + Number(p), 0);
  return sum > 0 ? Math.round(sum * 100) / 100 : null;
}

/**
 * A date cell → candidate dates (UTC midnight), best first. `near` (the row
 * above's date) settles day/month order and gives a year when none is written.
 */
export function parseExpenseDate(cell: Cell, near: Date | null): Date | null {
  if (cell instanceof Date) return utc(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
  const s = text(cell);
  if (!s) return null;
  const closest = (options: (Date | null)[]) => {
    const ok = options.filter((d): d is Date => d !== null);
    if (!near) return ok[0] ?? null;
    return ok.sort((a, b) => Math.abs(a.getTime() - near.getTime()) - Math.abs(b.getTime() - near.getTime()))[0] ?? null;
  };
  const year = near?.getUTCFullYear();
  let m: RegExpMatchArray | null;
  // Apr/20/2024
  if ((m = s.match(/([A-Za-z]{3})[A-Za-z]*\/(\d{1,2})\/(\d{4})\b/)) && MONTHS[m[1].toLowerCase()]) {
    return utc(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  }
  // 2026-02-17
  if ((m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) return utc(+m[1], +m[2], +m[3]);
  // 18/02/2025, 7/23/2026, 04/019/2026: day/month or month/day, whichever is possible and nearest.
  if ((m = s.match(/(\d{1,3})\/(\d{1,3})\/(\d{4})\b/))) return closest([utc(+m[3], +m[2], +m[1]), utc(+m[3], +m[1], +m[2])]);
  // 14-Sept, 24-March, 1-May-2026
  if ((m = s.match(/^(\d{1,2})-([A-Za-z]{3})[A-Za-z]*(?:-(\d{4}))?$/)) && MONTHS[m[2].toLowerCase()]) {
    const y = m[3] ? +m[3] : year;
    return y ? closest([utc(y, MONTHS[m[2].toLowerCase()], +m[1])]) : null;
  }
  // 17/02 Shabana a/c (no year)
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?!\/)\b/)) && year) {
    return closest([utc(year, +m[2], +m[1]), utc(year, +m[1], +m[2])]);
  }
  return null;
}

const has = (words: string, ...re: RegExp[]) => re.some((r) => r.test(words));

/** The sheet's category, refined by what the row says. */
export function categoryOf(sheetCategory: string, words: string): Category {
  const w = words.toLowerCase();
  if (has(w, /\bsalary\b/)) return 'salary';
  const sheet = sheetCategory.toLowerCase();
  // Farming invoices list everything ("Road constructions, pitting labour…"): building only outside them.
  if (sheet.startsWith('civil') || (!sheet.startsWith('farming') && has(w, /construction|\bsahir\b|\bwall\b|\brcc\b/))) return 'building';
  if (sheet.startsWith('consult')) return 'advice';
  if (has(w, /\bland\b/, /registry|ragistry|patwari|jamabandi|bigha/)) return 'land';
  if (has(w, /repair/)) return 'repair';
  if (has(w, /labou?r|laubor/)) return 'labour';
  if (has(w, /petrol|diesel|\bfuel\b/)) return 'fuel';
  if (has(w, /\bseeds?\b|\bplants?\b|sapling|napier|naiper|nursery|gourd/)) return 'seeds';
  if (has(w, /rotav|weeder|\bcart\b|crates|carets|\btools?\b|\bpipe\b/)) return 'tools';
  if (sheet.startsWith('farming')) return 'farming';
  if (sheet.startsWith('setup')) return 'setup';
  return 'other';
}

/** Task · Description · Comments, without repeats, plus any file note that isn't a bill we copy. */
function notesOf(r: Row, extra: string[]): string | null {
  const parts: string[] = [];
  for (const p of [text(r['Task']), text(r['Description']), text(r['Comments']), ...extra]) {
    const t = p.replace(/\s+/g, ' ').trim();
    if (t && !parts.some((x) => x.toLowerCase() === t.toLowerCase())) parts.push(t);
  }
  return parts.length ? parts.join(' · ').slice(0, 2000) : null;
}

/** Bills in the File and Comments columns; the File text that isn't one stays in the note. */
function billsOf(r: Row): { bills: PlannedBill[]; fileNote: string | null } {
  const bills: PlannedBill[] = [];
  const file = text(r['File']);
  const image = appSheetImagePath(file);
  if (image) bills.push({ image });
  for (const cell of [file, text(r['Comments'])]) {
    for (const link of cell.split(/\s+/)) {
      const id = driveFileId(link);
      if (id && !bills.some((b) => b.driveId === id)) bills.push({ driveId: id });
    }
  }
  const fileNote = image || driveFileId(file) ? null : file || null;
  return { bills, fileNote };
}

/** Plan every row of the Expense tab. `rows` come with their sheet row numbers. */
export function planExpenses(rows: { row: number; values: Row }[]): ExpensePlan {
  const skipped = { cancelled: 0, noAmount: 0, total: 0 };
  let guessedDates = 0;
  const kept: { row: number; values: Row; date: Date | null; amount: number }[] = [];
  let near: Date | null = null;
  for (const { row, values: r } of rows) {
    const service = text(r['Service Status']).toUpperCase();
    const payment = text(r['Payment Status']).toUpperCase();
    if (service === 'CANCELLED' || payment === 'CANCELLED') {
      skipped.cancelled++;
      continue;
    }
    const amount = parseAmount(r['Expense']);
    if (amount === null) {
      skipped.noAmount++;
      continue;
    }
    // The hand-made total under the list: an amount and nothing else.
    if (!text(r['Task']) && !text(r['Description']) && !text(r['Category']) && !text(r['Date'])) {
      skipped.total++;
      continue;
    }
    const date = parseExpenseDate(r['Date'], near);
    if (date) near = date;
    kept.push({ row, values: r, date, amount });
  }

  // Rows without a usable date take the row above's (or, at the top, the first dated row's).
  const firstDate = kept.find((k) => k.date)?.date ?? null;
  let above: Date | null = null;
  const expenses: PlannedExpense[] = [];
  for (const k of kept) {
    const r = k.values;
    let spentOn = k.date;
    const extra: string[] = [];
    if (spentOn) above = spentOn;
    else {
      spentOn = above ?? firstDate ?? new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS);
      guessedDates++;
      extra.push(text(r['Date']) ? `Date in sheet: ${text(r['Date'])}` : 'No date in sheet');
    }
    const { bills, fileNote } = billsOf(r);
    if (fileNote) extra.unshift(fileNote);
    const service = text(r['Service Status']).toUpperCase();
    const payment = text(r['Payment Status']).toUpperCase();
    const words = [r['Task'], r['Description'], r['Comments']].map(text).join(' ');
    expenses.push({
      clientId: `${SHEET_PREFIX}${k.row}`,
      spentOn,
      amountInr: k.amount,
      category: categoryOf(text(r['Category']), words),
      notes: notesOf(r, extra),
      // PAID is paid; PENDING is still to pay; blank counts as paid unless the work is still pending.
      paid: payment === 'PAID' || (payment === '' && service !== 'PENDING'),
      bills,
    });
  }
  return { expenses, skipped, guessedDates };
}
