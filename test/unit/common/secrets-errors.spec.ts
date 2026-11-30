import { describe, expect, it, vi } from 'vitest';

// Make the low-level scrypt call fail, to check the error reaches the caller.
vi.mock('node:crypto', async (orig) => ({
  ...(await orig<typeof import('node:crypto')>()),
  scrypt: (_p: string, _s: Buffer, _l: number, cb: (err: Error | null, key?: Buffer) => void) =>
    cb(new Error('scrypt failed')),
}));

describe('PIN hashing errors', () => {
  it('rejects when scrypt fails', async () => {
    const { hashPin } = await import('../../../src/common/auth/secrets');
    await expect(hashPin('1234')).rejects.toThrow('scrypt failed');
  });
});
