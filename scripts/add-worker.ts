/**
 * Add a farm worker (name + PIN) from the command line. The app's Workers
 * screen (owner sign-in) does the same; this stays for setup and scripts.
 * The first run also creates the farm's join code and prints it — the
 * code phones are set up with.
 *
 *   npm run worker:add -- --name Ramesh --pin 135790
 *   npm run worker:add -- --name Sita --pin 246813 --farm kovana
 *   npm run worker:add -- --new-code            # replace the farm code
 *   npm run worker:add -- --farm demo --create-farm "Demo Farm" --name Reviewer --pin 246810
 *       # makes a separate farm (crops, work types and fields copied from kovana)
 *       # for app-store reviewers; see docs/STORE.md
 *
 * Uses DATABASE_URL (use the direct connection string, port 5432).
 */
import { PrismaClient } from '@prisma/client';
import { generateJoinCode, hashJoinCode, hashPin } from '../src/common/auth/secrets';
import { createFarm } from './demo/farm';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const slug = arg('farm') ?? 'kovana';
  const name = arg('name')?.trim();
  const pin = arg('pin');
  const newCode = process.argv.includes('--new-code');
  const createAs = arg('create-farm')?.trim();

  if (!name && !newCode) {
    throw new Error('Usage: npm run worker:add -- --name <name> --pin <4-6 digits> [--farm <slug>] [--new-code]');
  }
  if (name && !/^\d{6}$/.test(pin ?? '')) throw new Error('--pin must be 6 digits');

  const prisma = new PrismaClient();
  try {
    const farm = (await prisma.farm.findUnique({ where: { slug } })) ?? (createAs ? await createFarm(prisma, slug, createAs) : null);
    if (!farm) throw new Error(`No farm with slug "${slug}". Run the seed first, or add --create-farm "<name>".`);

    const existing = await prisma.workerJoinCode.findUnique({ where: { farmId: farm.id } });
    if (!existing || newCode) {
      const code = generateJoinCode();
      await prisma.workerJoinCode.upsert({
        where: { farmId: farm.id },
        update: { code, codeHash: hashJoinCode(code), createdAt: new Date() },
        create: { farmId: farm.id, code, codeHash: hashJoinCode(code) },
      });
      console.log(`Farm code for ${farm.name}: ${code}   (also shown on the app's Workers screen)`);
    } else {
      console.log(`${farm.name} already has a farm code. Use --new-code to replace it.`);
    }

    if (name) {
      const worker = await prisma.worker.upsert({
        where: { farmId_name: { farmId: farm.id, name } },
        update: { pinHash: await hashPin(pin!), pinDigits: 6, active: true, tokenVersion: { increment: 1 }, failedPinAttempts: 0, lockedUntil: null, pinLockouts: 0 },
        create: { farmId: farm.id, name, pinHash: await hashPin(pin!), pinDigits: 6 },
      });
      console.log(`Worker ready: ${worker.name} (PIN set)`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
