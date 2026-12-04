import { describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import {
  assertOwnReplay,
  isReplayed,
  REPLAY_HEADER,
  replayed,
  ReplayHeaderInterceptor,
} from '../../../src/common/http/replay';
import { ShowHiddenDto, showHidden } from '../../../src/common/utils/show-hidden.dto';
import { check } from '../../helpers/validate';
import { httpContext } from '../../helpers/mocks';

describe('offline retry replays', () => {
  it('marks a replayed answer and the interceptor adds the header', async () => {
    const reply = { header: vi.fn() };
    const ctx = httpContext({}, reply);
    const saved = replayed({ id: 1n });
    expect(isReplayed(saved)).toBe(true);
    expect(isReplayed({ id: 1n })).toBe(false);
    expect(isReplayed(null)).toBe(false);
    expect(isReplayed('x')).toBe(false);

    const i = new ReplayHeaderInterceptor();
    expect(await lastValueFrom(i.intercept(ctx, { handle: () => of(saved) }))).toBe(saved);
    expect(reply.header).toHaveBeenCalledWith(REPLAY_HEADER, 'true');
    reply.header.mockClear();
    await lastValueFrom(i.intercept(ctx, { handle: () => of({ id: 2n }) }));
    expect(reply.header).not.toHaveBeenCalled();
  });

  it("refuses a worker replaying someone else's entry; members and own entries pass", () => {
    const worker = { kind: 'worker', workerId: 'w1', name: 'R' } as const;
    const member = { kind: 'member', userId: 'u1', email: 'e' } as const;
    expect(() => assertOwnReplay(worker, { workerId: 'w1' })).not.toThrow();
    expect(() => assertOwnReplay(member, { workerId: 'w2' })).not.toThrow();
    const err = (() => {
      try {
        assertOwnReplay(worker, { workerId: 'w2' });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'CLIENT_ID_TAKEN' });
    expect(() => assertOwnReplay(worker, { workerId: null })).toThrow(ConflictException);
  });
});

describe('show hidden entries', () => {
  it('takes all=true or the older includeInactive=true', async () => {
    expect(showHidden((await check(ShowHiddenDto, { all: 'true' })).instance)).toBe(true);
    expect(showHidden((await check(ShowHiddenDto, { includeInactive: '1' })).instance)).toBe(true);
    expect(showHidden((await check(ShowHiddenDto, { all: 'false' })).instance)).toBe(false);
    expect(showHidden(undefined)).toBe(false);
    expect((await check(ShowHiddenDto, { all: true })).errors).toEqual([]);
  });
});
