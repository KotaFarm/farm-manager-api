export type CsvCell = string | number | null | undefined;

/**
 * One CSV cell. Quotes when needed, and defuses spreadsheet formulas
 * (a cell starting with = + - @ would run as a formula in Excel/Sheets).
 */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows → CSV text (CRLF line endings, as Excel expects). */
export function toCsv(rows: CsvCell[][]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
