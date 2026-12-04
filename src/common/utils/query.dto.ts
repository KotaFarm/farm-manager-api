import { BadRequestException } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

/** Inclusive date range, shared by every list, report and export. */
export class DateRangeDto {
  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  to?: string;
}

/** Most rows one list page may ask for. */
export const MAX_PAGE = 500;

/**
 * A date-ordered list (newest first). Without `paged` the answer is a bare
 * array of at most `limit` rows, as before. With `paged=true` it is
 * `{ data, nextCursor }`: pass `nextCursor` back as `cursor` for the next
 * page; null means there are no more.
 */
export class PagedListDto extends DateRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  limit?: number;

  /** Answer `{ data, nextCursor }` instead of a bare array. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  paged?: boolean;

  /** `nextCursor` from the previous page (only with `paged=true`). */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,80}$/, { message: 'cursor is not valid' })
  cursor?: string;
}

/** Where a page ends: the last row's date and id (newest-first order). */
export interface PageCursor {
  date: Date;
  id: bigint;
}

/** Opaque to clients: base64url of `YYYY-MM-DD.id`. */
export function encodeCursor(date: Date, id: bigint): string {
  return Buffer.from(`${date.toISOString().slice(0, 10)}.${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): PageCursor {
  const m = /^(\d{4}-\d{2}-\d{2})\.(\d{1,19})$/.exec(Buffer.from(cursor, 'base64url').toString());
  if (!m) throw new BadRequestException('cursor is not valid');
  return { date: new Date(m[1]), id: BigInt(m[2]) };
}

/**
 * Rows strictly after the cursor in (date desc, id desc) order, for a Prisma
 * `where`. Keyset paging: stable when rows are added or deleted meanwhile.
 */
export function afterCursor<F extends string>(field: F, c: PageCursor | undefined) {
  if (!c) return undefined;
  return {
    OR: [{ [field]: { lt: c.date } }, { [field]: c.date, id: { lt: c.id } }],
  } as { OR: Record<string, unknown>[] };
}

/**
 * Shapes a list answer. `rows` were fetched with `limit + 1` when paged, so
 * an extra row means there is another page.
 */
export function pageOf<R, V>(
  rows: R[],
  limit: number,
  paged: boolean | undefined,
  view: (r: R) => V,
  keyOf: (r: R) => PageCursor,
): V[] | { data: V[]; nextCursor: string | null } {
  if (!paged) return rows.slice(0, limit).map(view);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const more = rows.length > limit && last !== undefined;
  return {
    data: page.map(view),
    nextCursor: more ? encodeCursor(keyOf(last).date, keyOf(last).id) : null,
  };
}
