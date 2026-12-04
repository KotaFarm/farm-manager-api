import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  afterCursor,
  decodeCursor,
  encodeCursor,
  pageOf,
  PagedListDto,
} from '../../../src/common/utils/query.dto';
import { EXPORT_PAGE, forEachPage, sqlDay } from '../../../src/common/utils/report-sql';
import { check } from '../../helpers/validate';

describe('list paging', () => {
  it('cursors round-trip and stay opaque', () => {
    const c = encodeCursor(new Date('2026-11-29T00:00:00Z'), 12345678901234n);
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(c)).toEqual({ date: new Date('2026-11-29'), id: 12345678901234n });
  });

  it('refuses a cursor it did not make', () => {
    expect(() => decodeCursor('nonsense')).toThrow(BadRequestException);
    expect(() => decodeCursor(Buffer.from('2026-11-29.x').toString('base64url'))).toThrow('cursor is not valid');
  });

  it('builds the keyset condition only when continuing', () => {
    expect(afterCursor('saleDate', undefined)).toBeUndefined();
    const date = new Date('2026-01-02');
    expect(afterCursor('saleDate', { date, id: 3n })).toEqual({
      OR: [{ saleDate: { lt: date } }, { saleDate: date, id: { lt: 3n } }],
    });
  });

  it('answers a bare array unless paged, then { data, nextCursor }', () => {
    const rows = [1, 2, 3].map((n) => ({ id: BigInt(n), d: new Date('2026-01-0' + n) }));
    const key = (r: (typeof rows)[number]) => ({ date: r.d, id: r.id });
    expect(pageOf(rows, 2, undefined, (r) => r.id, key)).toEqual([1n, 2n]);
    const paged = pageOf(rows, 2, true, (r) => r.id, key) as { data: bigint[]; nextCursor: string };
    expect(paged.data).toEqual([1n, 2n]);
    expect(decodeCursor(paged.nextCursor)).toEqual({ date: new Date('2026-01-02'), id: 2n });
    expect(pageOf(rows, 3, true, (r) => r.id, key)).toEqual({ data: [1n, 2n, 3n], nextCursor: null });
    expect(pageOf([], 3, true, (r: (typeof rows)[number]) => r.id, key)).toEqual({ data: [], nextCursor: null });
  });

  it('validates the paging query', async () => {
    expect((await check(PagedListDto, { limit: '20', paged: 'true', cursor: 'abc_-1' })).errors).toEqual([]);
    expect((await check(PagedListDto, { paged: '1' })).instance.paged).toBe(true);
    expect((await check(PagedListDto, { paged: 'no' })).instance.paged).toBe(false);
    expect((await check(PagedListDto, { limit: '501' })).errors).not.toEqual([]);
    expect((await check(PagedListDto, { cursor: 'a b' })).errors).not.toEqual([]);
    expect((await check(PagedListDto, { from: 'yesterday' })).errors).not.toEqual([]);
  });
});

describe('report helpers', () => {
  it('turns a date into the day SQL casts', () => {
    expect(sqlDay(new Date('2026-11-01'))).toBe('2026-11-01');
  });

  it('walks every page of an export, continuing after the last id', async () => {
    const full = Array.from({ length: EXPORT_PAGE }, (_, i) => ({ id: BigInt(i + 1) }));
    const fetch = vi.fn()
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([{ id: 9999n }]);
    const seen: bigint[] = [];
    await forEachPage(fetch, (r: { id: bigint }) => seen.push(r.id));
    expect(seen).toHaveLength(EXPORT_PAGE + 1);
    expect(fetch).toHaveBeenNthCalledWith(1, undefined);
    expect(fetch).toHaveBeenNthCalledWith(2, BigInt(EXPORT_PAGE));
  });
});
