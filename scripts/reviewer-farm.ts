/**
 * The separate "Demo Farm" (slug `demo`) that app-store reviewers sign in to,
 * so they never see a real farm's workers or records. Run by GitHub Actions
 * ("Reviewer demo farm", .github/workflows/reviewer-farm.yml), then
 * `npm run demo -- add --farm demo` fills it with made-up entries.
 *
 * Makes the farm if missing (crops, work types and fields copied from kovana)
 * and sets its farm code from REVIEWER_CODE_HASH: only the code's hash is in
 * this public repo; the code itself is given to the owner privately. Safe to
 * run again.
 *
 * Uses DATABASE_URL (direct connection or session pooler, port 5432).
 */
import { PrismaClient } from '@prisma/client';
import { createFarm } from './demo/farm';

async function main() {
  const codeHash = process.env.REVIEWER_CODE_HASH?.trim();
  if (!codeHash || !/^[0-9a-f]{64}$/.test(codeHash)) throw new Error('REVIEWER_CODE_HASH must be a sha256 hex hash');
  const prisma = new PrismaClient();
  try {
    const farm = (await prisma.farm.findUnique({ where: { slug: 'demo' } })) ?? (await createFarm(prisma, 'demo', 'Demo Farm'));
    await prisma.workerJoinCode.upsert({
      where: { farmId: farm.id },
      update: { codeHash, code: null },
      create: { farmId: farm.id, codeHash, code: null },
    });
    console.log('Demo Farm ready, farm code set');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
