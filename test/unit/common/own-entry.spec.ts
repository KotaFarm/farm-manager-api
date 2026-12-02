import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { WORKER_FIX_WINDOW_MS, assertMayChange } from '../../../src/common/auth/own-entry';

const now = new Date('2026-12-01T12:00:00Z');
const worker = { kind: 'worker' as const, workerId: 'w1', name: 'Ramesh' };

describe('assertMayChange', () => {
  it('members may change anything', () => {
    expect(() => assertMayChange({ kind: 'member', userId: 'u1' }, { workerId: null, createdAt: new Date(0) }, now)).not.toThrow();
  });

  it('a worker: own entries only, up to exactly 24 hours after saving', () => {
    const at = (ms: number) => new Date(now.getTime() - ms);
    expect(() => assertMayChange(worker, { workerId: 'w1', createdAt: at(WORKER_FIX_WINDOW_MS) }, now)).not.toThrow();
    expect(() => assertMayChange(worker, { workerId: 'w1', createdAt: at(WORKER_FIX_WINDOW_MS + 1) }, now)).toThrow(ForbiddenException);
    expect(() => assertMayChange(worker, { workerId: 'w2', createdAt: at(0) }, now)).toThrow(ForbiddenException);
    expect(() => assertMayChange(worker, { workerId: null, createdAt: at(0) })).toThrow(ForbiddenException);
  });
});
