/**
 * Seed: the Kovana farm, (optionally) the owner membership, and the crop master
 * list with vernacular aliases. Safe to re-run — everything upserts.
 *
 *   npm run prisma:seed
 *
 * Set OWNER_USER_ID in .env to also link that user to the farm as admin.
 */
import { CropCategory, PrismaClient } from '@prisma/client';
import { PERMISSIONS } from '../src/common/auth/permissions';

const prisma = new PrismaClient();

// Canonical crop + local aliases (so "Dhaniya", "Kheera", etc. resolve to one).
const CROPS: {
  name: string;
  /** Hindi name shown on the app's crop tiles. */
  localName?: string;
  category: CropCategory;
  baselineKg: number;
  aliases: string[];
}[] = [
  { name: 'Tomato', localName: 'टमाटर', category: 'VEGETABLE', baselineKg: 91.95, aliases: ['Tamatar'] },
  { name: 'Palak', localName: 'पालक', category: 'VEGETABLE', baselineKg: 66.5, aliases: ['Spinach'] },
  { name: 'Cauliflower', localName: 'फूल गोभी', category: 'VEGETABLE', baselineKg: 60, aliases: ['Phool Gobhi'] },
  { name: 'Green Peas', localName: 'मटर', category: 'LEGUME', baselineKg: 27, aliases: ['Matar', 'Peas'] },
  { name: 'Carrot', localName: 'गाजर', category: 'VEGETABLE', baselineKg: 17, aliases: ['Gajar'] },
  { name: 'Potato', localName: 'आलू', category: 'VEGETABLE', baselineKg: 15, aliases: ['Aloo'] },
  { name: 'Radish', localName: 'मूली', category: 'VEGETABLE', baselineKg: 15, aliases: ['Mooli'] },
  { name: 'Chana', localName: 'चना', category: 'LEGUME', baselineKg: 14, aliases: ['Chickpea', 'Gram'] },
  { name: 'Cabbage', localName: 'पत्ता गोभी', category: 'VEGETABLE', baselineKg: 10, aliases: ['Patta Gobhi'] },
  { name: 'Methi leaves', localName: 'मेथी', category: 'HERB', baselineKg: 10, aliases: ['Fenugreek Leaves', 'Methi'] },
  { name: 'Kalibatli', category: 'OTHER', baselineKg: 10, aliases: [] },
  { name: 'Wild Spinach', localName: 'बथुआ', category: 'HERB', baselineKg: 8, aliases: ['Bathua'] },
  { name: 'Brinjal', localName: 'बैंगन', category: 'VEGETABLE', baselineKg: 7, aliases: ['Eggplant', 'Baingan'] },
  { name: 'Coriander', localName: 'धनिया', category: 'HERB', baselineKg: 5, aliases: ['Dhaniya'] },
  { name: 'Beetroot', localName: 'चुकंदर', category: 'VEGETABLE', baselineKg: 4.2, aliases: ['Chukandar'] },
  { name: 'Methi seeds', localName: 'मेथी दाना', category: 'SPICE', baselineKg: 2, aliases: ['Fenugreek Seeds'] },
  { name: 'Cowpea', localName: 'लोबिया', category: 'LEGUME', baselineKg: 2, aliases: ['Cow Pea', 'Lobia'] },
  { name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE', baselineKg: 1.25, aliases: ['Bhindi', 'Lady Finger'] },
  { name: 'Garlic', localName: 'लहसुन', category: 'SPICE', baselineKg: 0, aliases: ['Lehsun'] },
  { name: 'Corn', localName: 'मक्का', category: 'GRAIN', baselineKg: 0, aliases: ['Maize', 'Bhutta'] },
  { name: 'Urad Dal', localName: 'उड़द', category: 'LEGUME', baselineKg: 0, aliases: ['Black Gram'] },
  { name: 'Guava', localName: 'अमरूद', category: 'FRUIT', baselineKg: 0, aliases: ['Amrood'] },
  { name: 'Capsicum', localName: 'शिमला मिर्च', category: 'VEGETABLE', baselineKg: 0, aliases: ['Shimla Mirch', 'Green Pepper', 'Bell Pepper'] },
  { name: 'Cucumber', localName: 'खीरा', category: 'VEGETABLE', baselineKg: 0, aliases: ['Kheera'] },
  { name: 'Peanuts', localName: 'मूंगफली', category: 'LEGUME', baselineKg: 0, aliases: [] },
  { name: 'Ridge Gourd', localName: 'तोरई', category: 'VEGETABLE', baselineKg: 0, aliases: ['Tori', 'Turai'] },
  { name: 'Sponge Gourd', localName: 'नेनुआ', category: 'VEGETABLE', baselineKg: 0, aliases: ['Nenua', 'Gilki'] },
  { name: 'Bottle Gourd', localName: 'लौकी', category: 'VEGETABLE', baselineKg: 0, aliases: ['Lauki', 'Ghiya'] },
  { name: 'Bitter Gourd', localName: 'करेला', category: 'VEGETABLE', baselineKg: 0, aliases: ['Karela'] },
  { name: 'Chilli', localName: 'मिर्च', category: 'SPICE', baselineKg: 0, aliases: ['Mirchi', 'Green Chilli'] },
  { name: 'Onion', localName: 'प्याज़', category: 'VEGETABLE', baselineKg: 0, aliases: ['Pyaz'] },
  { name: 'Broccoli', localName: 'ब्रोकली', category: 'VEGETABLE', baselineKg: 0, aliases: [] },
  { name: 'Pomegranate', localName: 'अनार', category: 'FRUIT', baselineKg: 0, aliases: ['Anar'] },
  { name: 'Tulsi', localName: 'तुलसी', category: 'HERB', baselineKg: 0, aliases: ['Holy Basil'] },
  { name: 'Napier Grass', localName: 'नेपियर घास', category: 'OTHER', baselineKg: 0, aliases: ['Elephant Grass'] },
  // Forest trees (tagged in the Trees list).
  { name: 'Neem', localName: 'नीम', category: 'TREE', baselineKg: 0, aliases: [] },
  { name: 'Sheesham', localName: 'शीशम', category: 'TREE', baselineKg: 0, aliases: ['Indian Rosewood'] },
  { name: 'Karanj', localName: 'करंज', category: 'TREE', baselineKg: 0, aliases: ['Pongamia'] },
  { name: 'Amla', localName: 'आंवला', category: 'FRUIT', baselineKg: 0, aliases: ['Amla Tree', 'Indian Gooseberry'] },
  { name: 'Bamboo', localName: 'बांस', category: 'TREE', baselineKg: 0, aliases: ['Bamboo Plant'] },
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
  { name: 'Pruning', localName: 'छंटाई', icon: 'pruning' },
  { name: 'Maintenance', localName: 'रखरखाव', icon: 'maintenance' },
  { name: 'Other', localName: 'अन्य', icon: 'other' },
];

// Zones as named in the Daily Work log (crop = main crop grown there, if seeded).
const ZONES: { name: string; crop?: string }[] = [
  { name: 'Vegetable Beds' },
  { name: 'Okra Field', crop: 'Okra' },
  { name: 'Turmeric Field' },
  { name: 'Broccoli & Tomato' },
  { name: 'Gourds' },
  { name: 'Boundary' },
  { name: 'Shade net' },
  { name: 'Food Forest' },
  { name: 'Native Forest' },
  { name: 'House Area' },
  { name: 'Vatika' },
];

// Zones seeded earlier that turned out not to be real places: hidden
// (active: false), never deleted, so old entries keep their zone.
const RETIRED_ZONES = ['New Forest'];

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
        update: { category: c.category, baselineKg: c.baselineKg, localName: c.localName },
        create: {
          farmId: farm.id,
          name: c.name,
          localName: c.localName,
          category: c.category,
          baselineKg: c.baselineKg,
        },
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
    await prisma.zone.updateMany({
      where: { farmId: farm.id, name: { in: RETIRED_ZONES } },
      data: { active: false },
    });
    console.log(`  ✓ Seeded ${ACTIVITY_TYPES.length} activity types and ${ZONES.length} zones`);

    if (ownerId) {
      await prisma.farmMembership.upsert({
        where: { userId_farmId: { userId: ownerId, farmId: farm.id } },
        update: { role: 'owner' },
        create: { userId: ownerId, farmId: farm.id, role: 'owner', permissions: [...PERMISSIONS] },
      });
      console.log(`  ✓ Linked owner ${ownerId} as Owner`);
    }
  }

  if (!ownerId) console.log('… OWNER_USER_ID not set — skipped owner link.');

  // Email allowlist — membership is created automatically on first login.
  // The farm owner is an Owner (changes everything).
  const INVITES = [
    { email: 'gaganmani90@gmail.com', role: 'owner', permissions: [...PERMISSIONS] },
    { email: 'shivanidwivedi168@gmail.com', role: 'owner', permissions: [...PERMISSIONS] },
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
