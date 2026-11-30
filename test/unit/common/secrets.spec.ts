import { describe, expect, it } from 'vitest';
import {
  generateJoinCode,
  hashJoinCode,
  hashPin,
  normalizeJoinCode,
  verifyPin,
} from '../../../src/common/auth/secrets';

describe('PIN hashing', () => {
  it('hashes with a random salt and verifies the right PIN only', async () => {
    const a = await hashPin('1234');
    const b = await hashPin('1234');
    expect(a).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(a).not.toBe(b); // salted
    expect(await verifyPin('1234', a)).toBe(true);
    expect(await verifyPin('4321', a)).toBe(false);
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPin('1234', 'bcrypt$aa$bb')).toBe(false);
    expect(await verifyPin('1234', 'scrypt$$bb')).toBe(false);
    expect(await verifyPin('1234', 'scrypt$aa')).toBe(false);
    // non-hex / wrong-length keys must never match (an empty key would "equal" an empty key)
    expect(await verifyPin('1234', 'scrypt$aa$zz')).toBe(false);
    expect(await verifyPin('1234', 'scrypt$aa$abcd')).toBe(false);
  });
});

describe('join codes', () => {
  it('generates readable XXXX-XXXX codes without ambiguous characters', () => {
    for (let i = 0; i < 50; i++) {
      expect(generateJoinCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    }
  });

  it('normalises case, spaces and dashes', () => {
    expect(normalizeJoinCode(' k7qx-m2pa ')).toBe('K7QXM2PA');
    expect(hashJoinCode('k7qx m2pa')).toBe(hashJoinCode('K7QX-M2PA'));
    expect(hashJoinCode('K7QX-M2PA')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashJoinCode('K7QX-M2PA')).not.toBe(hashJoinCode('K7QX-M2PB'));
  });
});
