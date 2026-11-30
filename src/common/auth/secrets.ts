import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Small, dependency-free helpers for worker PINs and farm join codes.
 * Pure functions — no database, no Nest — so they are easy to reason about.
 */

const SCRYPT_KEY_LENGTH = 32;

function scryptAsync(secret: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, keyLength, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Hash a PIN with a random salt. Format: scrypt$<salt hex>$<key hex>. */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pin, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

/** Constant-time check of a PIN against a stored hash. */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  if (expected.length !== SCRYPT_KEY_LENGTH) return false;
  const actual = await scryptAsync(pin, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

// No 0/O, 1/I/L — easy to read aloud and type on a phone.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A new farm join code, e.g. "K7QX-M2PA" (8 random characters). */
export function generateJoinCode(): string {
  let raw = '';
  for (let i = 0; i < 8; i++) raw += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** "k7qx m2pa" and "K7QX-M2PA" are the same code. */
export function normalizeJoinCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Only this hash is stored; the code itself is shown to the owner once. */
export function hashJoinCode(code: string): string {
  return createHash('sha256').update(normalizeJoinCode(code)).digest('hex');
}
