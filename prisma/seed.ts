/**
 * Seed: create the Kovana farm. Optionally link the owner as admin.
 *
 *   1. Run once:  npm run prisma:seed   → creates the farm.
 *   2. Log in via the app once so your Supabase user exists.
 *   3. Put your Supabase user id in OWNER_USER_ID (.env) and run the seed again
 *      to link yourself to the farm as admin.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const farm = await prisma.farm.upsert({
    where: { slug: 'kovana' },
    update: {},
    create: { name: 'Kovana Natural Farm', slug: 'kovana', timezone: 'Asia/Kolkata' },
  });
  console.log(`✓ Farm ready: ${farm.name} (${farm.id})`);

  const ownerId = process.env.OWNER_USER_ID?.trim();
  if (ownerId) {
    await prisma.profile.upsert({
      where: { id: ownerId },
      update: {},
      create: { id: ownerId },
    });
    await prisma.farmMembership.upsert({
      where: { userId_farmId: { userId: ownerId, farmId: farm.id } },
      update: { role: 'admin' },
      create: { userId: ownerId, farmId: farm.id, role: 'admin' },
    });
    console.log(`✓ Linked owner ${ownerId} as admin of ${farm.name}`);
  } else {
    console.log('… OWNER_USER_ID not set — skipped owner link (see comments).');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
