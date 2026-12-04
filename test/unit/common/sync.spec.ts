import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { parseIfMatch, updateOrConflict, versionedWhere, EDIT_CONFLICT_MESSAGE } from '../../../src/common/http/if-match';
import { DELETIONS_KEEP_DAYS, noteDeletion } from '../../../src/common/utils/deletions';
import { isRecordNotFound } from '../../../src/common/utils/prisma-errors';
import { mockPrisma } from '../../helpers/mocks';

describe('If-Match', () => {
  it('reads a version as a number, quoted or weak; nothing means no check', () => {
    expect(parseIfMatch(undefined)).toBeUndefined();
    expect(parseIfMatch('')).toBeUndefined();
    expect(parseIfMatch('3')).toBe(3);
    expect(parseIfMatch(' "12" ')).toBe(12);
    expect(parseIfMatch('W/"7"')).toBe(7);
    for (const bad of ['*', 'abc', '"1', '-1', '1.5', '1234567890']) {
      expect(() => parseIfMatch(bad)).toThrow(BadRequestException);
    }
  });

  it('adds the version to the update where only when one was sent', () => {
    expect(versionedWhere(5n, undefined)).toEqual({ id: 5n });
    expect(versionedWhere(5n, 0)).toEqual({ id: 5n, version: 0 });
  });

  it('turns "no row matched" into 409 EDIT_CONFLICT only for a checked edit', async () => {
    const gone = Object.assign(new Error('gone'), { code: 'P2025' });
    expect(await updateOrConflict(2, async () => 'ok')).toBe('ok');
    const err = await updateOrConflict(2, () => Promise.reject(gone)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'EDIT_CONFLICT', message: EDIT_CONFLICT_MESSAGE });
    await expect(updateOrConflict(undefined, () => Promise.reject(gone))).rejects.toBe(gone);
    const other = new Error('db');
    await expect(updateOrConflict(2, () => Promise.reject(other))).rejects.toBe(other);
  });

  it('knows Prisma\'s record-not-found error', () => {
    expect(isRecordNotFound({ code: 'P2025' })).toBe(true);
    expect(isRecordNotFound({ code: 'P2002' })).toBe(false);
    expect(isRecordNotFound(null)).toBe(false);
    expect(isRecordNotFound('P2025')).toBe(false);
  });
});

describe('deletions', () => {
  it('notes the delete and prunes notes older than the keep window, for one transaction', () => {
    const prisma = mockPrisma();
    prisma.deletion.create.mockReturnValue('create-op');
    prisma.deletion.deleteMany.mockReturnValue('prune-op');
    const now = new Date('2026-12-04T00:00:00Z');
    expect(noteDeletion(prisma as never, 'f1', 'sale', 9n, now)).toEqual(['create-op', 'prune-op']);
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'sale', recordId: 9n } });
    expect(prisma.deletion.deleteMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', deletedAt: { lt: new Date(now.getTime() - DELETIONS_KEEP_DAYS * 86_400_000) } },
    });
    vi.useFakeTimers({ now });
    noteDeletion(prisma as never, 'f1', 'harvest', 1n);
    expect(prisma.deletion.deleteMany).toHaveBeenLastCalledWith({
      where: { farmId: 'f1', deletedAt: { lt: new Date(now.getTime() - DELETIONS_KEEP_DAYS * 86_400_000) } },
    });
    vi.useRealTimers();
  });
});
