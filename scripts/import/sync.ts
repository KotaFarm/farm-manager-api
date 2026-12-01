/**
 * Helpers for re-running the AppSheet imports as a daily sync: spot rows
 * the sheet changed, and photos added after the first import.
 */

/** Values as the database returns them (Decimal, Date, bigint…) → comparable text. */
function norm(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'toNumber' in (v as object)) return String((v as { toNumber(): number }).toNumber());
  if (typeof v === 'number' || typeof v === 'bigint') return String(Number(v));
  return String(v);
}

/** The fields of `next` whose value differs from `current` (dates by day). */
export function changes<T extends Record<string, unknown>>(current: Record<string, unknown>, next: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(next)) {
    if (norm(current[k]) !== norm(v)) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function isEmpty(o: object): boolean {
  return Object.keys(o).length === 0;
}

/** Same lines (activity type + zone, in order)? Hours typed in the app are kept. */
export function sameLines(
  current: { activityTypeId: bigint; zoneId: bigint | null }[],
  next: { activityTypeId: bigint; zoneId: bigint | null }[],
): boolean {
  const key = (ls: typeof next) => ls.map((l) => `${l.activityTypeId}:${l.zoneId ?? ''}`).join(',');
  return key(current) === key(next);
}

/** Storage file name for a photo of an imported row: <stem>-<caption or n><ext>. */
export function photoFileName(stem: string, index: number, ext: string, caption?: string): string {
  return `${stem}-${(caption ?? String(index + 1)).toLowerCase()}${ext}`;
}

/** Is a photo with this storage file name already saved? */
export function hasPhoto(urls: string[], fileName: string): boolean {
  return urls.some((u) => u.endsWith(`/${fileName}`));
}
