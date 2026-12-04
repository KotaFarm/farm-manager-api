/** A date as the `YYYY-MM-DD` text a SQL `::date` cast takes (dates are kept in UTC). */
export function sqlDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Rows read per page when an export walks through everything. */
export const EXPORT_PAGE = 2000;

/**
 * Walks every row an export asks for, `EXPORT_PAGE` at a time, oldest
 * first: `fetch(afterId)` returns the next page (after that id, or the
 * first page). Nothing is capped, and only one page is held at a time.
 */
export async function forEachPage<R extends { id: bigint }>(
  fetch: (afterId?: bigint) => Promise<R[]>,
  each: (row: R) => void,
): Promise<void> {
  let afterId: bigint | undefined;
  for (;;) {
    const page = await fetch(afterId);
    page.forEach(each);
    if (page.length < EXPORT_PAGE) return;
    afterId = page[page.length - 1].id;
  }
}
