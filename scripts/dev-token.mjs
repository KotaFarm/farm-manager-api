/**
 * Mint a LOCAL-DEV JWT so you can call protected endpoints without Google login.
 * Signed with SUPABASE_JWT_SECRET (read from .env), so it passes JwtAuthGuard.
 *
 *   node scripts/dev-token.mjs <user-uuid> [email]
 *
 * NOT for production — developer convenience only.
 */
import { readFileSync } from 'node:fs';
import { SignJWT } from 'jose';

function fromEnvFile(key) {
  if (process.env[key]) return process.env[key];
  try {
    const txt = readFileSync(new URL('../.env', import.meta.url), 'utf8');
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, '').trim();
    }
  } catch {
    /* no .env — fall through */
  }
  return undefined;
}

const secretStr = fromEnvFile('SUPABASE_JWT_SECRET');
if (!secretStr) {
  console.error('ERROR: SUPABASE_JWT_SECRET not found (checked env and .env).');
  process.exit(1);
}
if (secretStr.length < 32) {
  console.error('ERROR: SUPABASE_JWT_SECRET must be at least 32 characters (the API refuses HS256 tokens otherwise).');
  process.exit(1);
}

const sub = process.argv[2];
const email = process.argv[3] ?? 'dev@example.com';
if (!sub) {
  console.error('usage: node scripts/dev-token.mjs <user-uuid> [email]');
  process.exit(1);
}

const secret = new TextEncoder().encode(secretStr);
// Looks like a Google sign-in: the API accepts no other kind.
const token = await new SignJWT({ email, app_metadata: { provider: 'google', providers: ['google'] } })
  .setProtectedHeader({ alg: 'HS256' })
  .setSubject(sub)
  .setAudience('authenticated')
  .setIssuedAt()
  .setExpirationTime('8h')
  .sign(secret);

console.log(token);
