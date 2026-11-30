/**
 * Seed: the Kovana farm, (optionally) the owner membership, and the crop master
 * list with vernacular aliases. Safe to re-run — everything upserts.
 *
 *   npm run prisma:seed
 *
 * Set OWNER_USER_ID in .env to also link that user to the farm as admin.
 */
import { CropCategory, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Canonical crop + local aliases (so "Dhaniya", "Kheera", etc. resolve to one).
const CROPS: {
  name: string;
  category: CropCategory;
  baselineKg: number;
  aliases: string[];
}[] = [
  { name: 'Tomato', category: 'VEGETABLE', baselineKg: 91.95, aliases: ['Tamatar'] },
  { name: 'Palak', category: 'VEGETABLE', baselineKg: 66.5, aliases: ['Spinach'] },
  { name: 'Cauliflower', category: 'VEGETABLE', baselineKg: 60, aliases: ['Phool Gobhi'] },
  { name: 'Green Peas', category: 'LEGUME', baselineKg: 27, aliases: ['Matar', 'Peas'] },
  { name: 'Carrot', category: 'VEGETABLE', baselineKg: 17, aliases: ['Gajar'] },
  { name: 'Potato', category: 'VEGETABLE', baselineKg: 15, aliases: ['Aloo'] },
  { name: 'Radish', category: 'VEGETABLE', baselineKg: 15, aliases: ['Mooli'] },
  { name: 'Chana', category: 'LEGUME', baselineKg: 14, aliases: ['Chickpea', 'Gram'] },
  { name: 'Cabbage', category: 'VEGETABLE', baselineKg: 10, aliases: ['Patta Gobhi'] },
  { name: 'Methi leaves', category: 'HERB', baselineKg: 10, aliases: ['Fenugreek Leaves', 'Methi'] },
  { name: 'Kalibatli', category: 'OTHER', baselineKg: 10, aliases: [] },
  { name: 'Wild Spinach', category: 'HERB', baselineKg: 8, aliases: ['Bathua'] },
  { name: 'Brinjal', category: 'VEGETABLE', baselineKg: 7, aliases: ['Eggplant', 'Baingan'] },
  { name: 'Coriander', category: 'HERB', baselineKg: 5, aliases: ['Dhaniya'] },
  { name: 'Beetroot', category: 'VEGETABLE', baselineKg: 4.2, aliases: ['Chukandar'] },
  { name: 'Methi seeds', category: 'SPICE', baselineKg: 2, aliases: ['Fenugreek Seeds'] },
  { name: 'Cowpea', category: 'LEGUME', baselineKg: 2, aliases: ['Cow Pea', 'Lobia'] },
  { name: 'Okra', category: 'VEGETABLE', baselineKg: 1.25, aliases: ['Bhindi', 'Lady Finger'] },
  { name: 'Garlic', category: 'SPICE', baselineKg: 0, aliases: ['Lehsun'] },
  { name: 'Corn', category: 'GRAIN', baselineKg: 0, aliases: ['Maize', 'Bhutta'] },
  { name: 'Urad Dal', category: 'LEGUME', baselineKg: 0, aliases: ['Black Gram'] },
  { name: 'Guava', category: 'FRUIT', baselineKg: 0, aliases: ['Amrood'] },
  { name: 'Capsicum', category: 'VEGETABLE', baselineKg: 0, aliases: ['Shimla Mirch', 'Green Pepper', 'Bell Pepper'] },
  { name: 'Cucumber', category: 'VEGETABLE', baselineKg: 0, aliases: ['Kheera'] },
  { name: 'Peanuts', category: 'LEGUME', baselineKg: 0, aliases: [] },
];

// Work-log pick-lists. Owners can rename / hide / add more in the app later;
// re-running the seed never overwrites their edits (update: {}).
const ACTIVITY_TYPES = [
  { name: 'Irrigation', localName: 'सिंचाई', icon: 'irrigation' },
  { name: 'Weeding', localName: 'निराई', icon: 'weeding' },
  { name: 'Harvesting', localName: 'कटाई', icon: 'harvesting' },
  { name: 'Planting', localName: 'रोपाई', icon: 'planting' },
  { name: 'Land Prep', localName: 'खेत तैयारी', icon: 'land-prep' },
  { name: 'Pest Control', localName: 'कीट नियंत्रण', icon: 'pest-control' },
  { name: 'Construction', localName: 'निर्माण', icon: 'construction' },
  { name: 'Other', localName: 'अन्य', icon: 'other' },
];

// Zones as named in the Daily Work log (crop = main crop grown there, if seeded).
const ZONES: { name: string; crop?: string }[] = [
  { name: 'Vegetable Beds' },
  { name: 'Okra Field', crop: 'Okra' },
  { name: 'Turmeric Field' },
  { name: 'Broccoli & Tomato' },
  { name: 'Gourds' },
  { name: 'New Forest' },
];

// Farms to seed. Every record in the system belongs to exactly one farm.
// active: false hides a farm everywhere without deleting its data.
const FARMS = [
  { name: 'Kovana Natural Farm', slug: 'kovana', active: true },
  { name: 'Miyawaki', slug: 'miyawaki', active: false },
];

async function main() {
  const ownerId = process.env.OWNER_USER_ID?.trim();
  if (ownerId) {
    await prisma.profile.upsert({ where: { id: ownerId }, update: {}, create: { id: ownerId } });
  }

  for (const f of FARMS) {
    const farm = await prisma.farm.upsert({
      where: { slug: f.slug },
      update: { isActive: f.active },
      create: { name: f.name, slug: f.slug, timezone: 'Asia/Kolkata', isActive: f.active },
    });
    console.log(`✓ Farm ready: ${farm.name} (${farm.id})`);

    for (const c of CROPS) {
      const crop = await prisma.crop.upsert({
        where: { farmId_name: { farmId: farm.id, name: c.name } },
        update: { category: c.category, baselineKg: c.baselineKg },
        create: { farmId: farm.id, name: c.name, category: c.category, baselineKg: c.baselineKg },
      });
      for (const alias of c.aliases) {
        await prisma.cropAlias.upsert({
          where: { cropId_alias: { cropId: crop.id, alias } },
          update: {},
          create: { cropId: crop.id, alias },
        });
      }
    }
    console.log(`  ✓ Seeded ${CROPS.length} crops with aliases`);

    for (const [i, t] of ACTIVITY_TYPES.entries()) {
      await prisma.activityType.upsert({
        where: { farmId_name: { farmId: farm.id, name: t.name } },
        update: {},
        create: { farmId: farm.id, ...t, sortOrder: i },
      });
    }
    for (const [i, z] of ZONES.entries()) {
      const crop = z.crop
        ? await prisma.crop.findUnique({ where: { farmId_name: { farmId: farm.id, name: z.crop } } })
        : null;
      await prisma.zone.upsert({
        where: { farmId_name: { farmId: farm.id, name: z.name } },
        update: {},
        create: { farmId: farm.id, name: z.name, cropId: crop?.id, sortOrder: i },
      });
    }
    console.log(`  ✓ Seeded ${ACTIVITY_TYPES.length} activity types and ${ZONES.length} zones`);

    if (ownerId) {
      await prisma.farmMembership.upsert({
        where: { userId_farmId: { userId: ownerId, farmId: farm.id } },
        update: { role: 'admin' },
        create: { userId: ownerId, farmId: farm.id, role: 'admin' },
      });
      console.log(`  ✓ Linked owner ${ownerId} as admin`);
    }
  }

  if (!ownerId) console.log('… OWNER_USER_ID not set — skipped owner link.');

  // Email allowlist — membership is created automatically on first login.
  const INVITES = [
    { email: 'gaganmani90@gmail.com', role: 'admin' },
    { email: 'ajaykumardostiya@gmail.com', role: 'supervisor' },
  ];
  for (const inv of INVITES) {
    await prisma.userInvite.upsert({
      where: { email: inv.email },
      update: { role: inv.role },
      create: inv,
    });
  }
  console.log(`✓ Seeded ${INVITES.length} user invites`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
