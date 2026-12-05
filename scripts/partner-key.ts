/**
 * Partner keys for the public API (`X-Api-Key`): a partner site that sends
 * one gets its own, higher rate limit, and we see when it last called.
 * Keys never unlock more data. Only the key's sha256 is stored, so the key
 * is printed once, here: send it to the partner privately (never commit it,
 * this repo is public).
 *
 *   npm run partner:key -- --farm kovana --name kotaearth.com   # make one
 *   npm run partner:key -- --farm kovana --list                  # names, ids, last used
 *   npm run partner:key -- --revoke <id>                         # stop a key
 *
 * Uses DATABASE_URL (use the direct connection string, port 5432).
 */
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hashPartnerKey } from '../src/modules/public/partner-key.guard';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const revoke = arg('revoke');
    if (revoke) {
      if (!/^\d+$/.test(revoke)) throw new Error('--revoke takes a key id (see --list)');
      await prisma.partnerKey.update({ where: { id: BigInt(revoke) }, data: { revokedAt: new Date() } });
      console.log(`Key ${revoke} revoked (servers forget it within 5 minutes).`);
      return;
    }
    const slug = arg('farm') ?? 'kovana';
    const farm = await prisma.farm.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (!farm) throw new Error(`No farm with slug "${slug}".`);
    if (process.argv.includes('--list')) {
      const keys = await prisma.partnerKey.findMany({ where: { farmId: farm.id }, orderBy: { id: 'asc' } });
      for (const k of keys) {
        console.log(`${k.id}\t${k.name}\t${k.revokedAt ? 'revoked' : 'active'}\tlast used ${k.lastUsedAt?.toISOString() ?? 'never'}`);
      }
      return;
    }
    const name = arg('name')?.trim();
    if (!name) throw new Error('Usage: npm run partner:key -- --farm <slug> --name <who it is for>');
    const key = `kfp_${randomBytes(24).toString('base64url')}`;
    const row = await prisma.partnerKey.create({ data: { farmId: farm.id, name, keyHash: hashPartnerKey(key) } });
    console.log(`Key ${row.id} for ${name} (${farm.name}). Shown only now:\n\n  ${key}\n\nThey send it as the X-Api-Key header.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
