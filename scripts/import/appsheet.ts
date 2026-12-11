/**
 * Shared helpers for importing the AppSheet workbook ("Kota Farm Activities
 * (2026).xlsx"). The workbook and its photo folders stay on the owner's Mac,
 * never in git (this repo is public). Pure functions here; the scripts that
 * use them talk to the database.
 */
import ExcelJS from 'exceljs';

export type Cell = string | number | Date | null;
export type Row = Record<string, Cell>;

/** Every row of one tab, keyed by the header row. Blank rows are dropped. */
export async function readTab(file: string, tab: string): Promise<Row[]> {
  return (await readTabRows(file, tab)).map((r) => r.values);
}

/** Like readTab, with each row's number in the sheet (the header is row 1). */
export async function readTabRows(file: string, tab: string): Promise<{ row: number; values: Row }[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const sheet = wb.worksheets.find((w) => w.name.trim() === tab);
  if (!sheet) throw new Error(`No "${tab}" tab in ${file}`);
  const header: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (c, i) => (header[i] = String(c.value ?? '').trim()));
  const rows: { row: number; values: Row }[] = [];
  sheet.eachRow((r, n) => {
    if (n === 1) return;
    const row: Row = {};
    header.forEach((h, i) => h && (row[h] = cellValue(r.getCell(i).value)));
    if (Object.values(row).some((v) => v !== null && v !== '')) rows.push({ row: n, values: row });
  });
  return rows;
}

function cellValue(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'object' && 'text' in v) return cellValue(v.text as ExcelJS.CellValue); // hyperlink (its text may be rich text)
  if (typeof v === 'object' && 'result' in v) return cellValue(v.result as ExcelJS.CellValue); // formula
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  return String(v);
}

export function text(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** A date cell (Date, or text like 4/24/2026 · 2026-02-17 · 1-May-2026) → UTC midnight. */
export function parseDate(v: Cell): Date {
  if (v instanceof Date) return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
  const s = text(v);
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return utc(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return utc(+m[3], +m[1], +m[2]);
  if ((m = s.match(/^(\d{1,2})-([A-Za-z]{3})[A-Za-z]*-(\d{4})$/)) && MONTHS[m[2].toLowerCase()]) {
    return utc(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  }
  throw new Error(`Unrecognised date: "${s}"`);
}

function utc(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d));
}

/** "Cucumber (Kheera)" → { name: "Cucumber", alias: "Kheera" }. */
export function splitCropName(raw: string): { name: string; alias?: string } {
  const m = raw.trim().match(/^(.*?)\s*\((.+)\)\s*$/);
  return m ? { name: m[1].trim(), alias: m[2].trim() } : { name: raw.trim() };
}

/** A Crop column cell: an AppSheet Crops-tab ID ("17", "9bab5d3c") or a name. */
export function cropNameFor(cell: Cell, cropsById: Map<string, string>): string {
  const raw = text(cell);
  return cropsById.get(raw) ?? raw;
}

/** The Crops tab → AppSheet ID → name. */
export function cropsByAppSheetId(rows: Row[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of rows) {
    const id = text(r['ID']);
    const name = text(r['Crop']);
    if (id && name) map.set(id, name);
  }
  return map;
}

/** Our crops and aliases, lower-cased, → crop id. */
export function cropIndex(crops: { id: bigint; name: string; aliases: { alias: string }[] }[]): Map<string, bigint> {
  const index = new Map<string, bigint>();
  for (const c of crops) {
    index.set(c.name.toLowerCase(), c.id);
    for (const a of c.aliases) if (!index.has(a.alias.toLowerCase())) index.set(a.alias.toLowerCase(), c.id);
  }
  return index;
}

/**
 * Find our crop for an AppSheet name: full name → name without brackets →
 * bracket alias. ("Methi" lands on Methi leaves via its alias: the November
 * picks of 0.3–1.4 kg are greens, whatever the Crops tab description says.)
 */
export function matchCrop(appSheetName: string, index: Map<string, bigint>): bigint | undefined {
  const { name, alias } = splitCropName(appSheetName);
  return (
    index.get(appSheetName.trim().toLowerCase()) ??
    index.get(name.toLowerCase()) ??
    (alias ? index.get(alias.toLowerCase()) : undefined)
  );
}

/** A Google Drive file id from a /file/d/<id>/ or ?id=<id> link. */
export function driveFileId(cell: Cell): string | null {
  const s = text(cell);
  const m = s.match(/drive\.google\.com\/file\/d\/([\w-]+)/) ?? s.match(/drive\.google\.com\/[^?]*\?(?:.*&)?id=([\w-]+)/);
  return m ? m[1] : null;
}

/** An AppSheet photo file path ("Some Table_Images/abc.Photo URL.0517.jpg"), or null. */
export function appSheetImagePath(cell: Cell): string | null {
  const s = text(cell);
  return /_Images\/.+\.(jpe?g|png|heic|webp)$/i.test(s) ? s : null;
}

export const GRADES: Record<string, 'HIGH' | 'MEDIUM' | 'LOW'> = { high: 'HIGH', medium: 'MEDIUM', low: 'LOW' };
