/**
 * One-time import of the harvest log (Google Sheet) into the database.
 *
 *   npx ts-node scripts/import-harvests.ts            # imports into 'kovana'
 *   npx ts-node scripts/import-harvests.ts miyawaki   # or another farm slug
 *
 * Handles the sheet's quirks:
 *  - Mixed date formats: 4/24/2026 · 2026-02-17 · 1-May-2026
 *  - Crop names with brackets: "Cucumber (Kheera)" → "Cucumber"
 *  - Vernacular names resolved via crop aliases (Dhaniya → Coriander, …)
 *  - Photo cells: only real URLs are kept (as GOOGLE_DRIVE photos);
 *    "paste link", bare filenames, and blanks are skipped
 *  - Safe to re-run: a row is skipped if an identical harvest
 *    (same date + crop + weight) already exists.
 */
import { HarvestQuality, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// date<TAB>crop<TAB>kg<TAB>quality<TAB>photo<TAB>notes
const RAW = `
4/24/2026\tBrinjal\t2.00\tHigh\thttps://drive.google.com/file/d/1yncEY8N-hidPb7spNcYOOLn8ahXn-IlK/view?usp=sharing\tSmall round variety; healthy
4/24/2026\tOkra\t3.75\tMedium\tpaste link\tSome pods over-mature — pick younger next time
4/24/2026\tTomato\t2.35\tHigh\tpaste link\tCherry/small variety; ripe and uniform
4/24/2026\tCarrot\t1.50\tMedium\tpaste link\tSmall but typical for natural farming
4/24/2026\tPalak\t5.00\tHigh\tpaste link\tExcellent — full leaves, fresh color
4/25/2026\tGarlic\t18.85\tLow\thttps://drive.google.com/file/d/1HucvlX1c_6F7mJWG8vT1_zPWHH4UgMWY/view?usp=sharing\tSmall bulbs; curing on floor — hang with airflow to protect quality
4/19/2026\tOkra\t5.00\tHigh\thttps://drive.google.com/file/d/125ngi_2zYZ6yVtVVluDPuzdGw8TDFuzh/view\tSmall-medium pods, fresh green
4/19/2026\tTomato\t1.20\tHigh\tpaste link\tYellow cherry variety, ripe and uniform
4/19/2026\tPalak\t7.00\tHigh\tpaste link\tFull leaves, vibrant color
4/11/2026\tCorn\t5.00\tHigh\thttps://drive.google.com/file/d/15Je2BsgJdgSCwvhjC1p5iF83perAgF_h/view\tFresh green husks, recently picked; ~20 cobs
3/28/2026\tChana\t11.00\tHigh\thttps://drive.google.com/file/d/1_igwp6DbPEl416tp0lubkD1Tb8i08LKQ/view\tEstimated weight; dried/threshed
3/28/2026\tUrad Dal\t2.50\tHigh\tC775D8FF-EDB6-4DF7-AA97-9F9C3CACF572_1_105_c.jpeg\tEstimated weight; minor chaff
3/28/2026\tMethi seeds\t4.00\tHigh\tC775D8FF-EDB6-4DF7-AA97-9F9C3CACF572_1_105_c.jpeg\tEstimated weight; fine and uniform
3/19/2026\tPotato\t10.00\tHigh\t34B3995E-928F-489C-AB38-E59BEAA072B2_1_105_c.jpeg\tTwo bowls combined; varied sizes
3/19/2026\tTomato\t3.00\tHigh\tpaste link\tCherry variety; ripe and uniform
3/19/2026\tCarrot\t1.50\tHigh\tpaste link\tRed Indian variety; good color
3/19/2026\tBeetroot\t0.80\tHigh\tpaste link\tSmall bulbs with stems
2026-02-17\tGreen Peas\t5.00\tHigh\thttps://drive.google.com/file/d/1mMwxzsLJv7ltgxKpUFbYgbZKVRO0WILp/view\tBig bowl; pods look plump and fresh
2026-02-17\tBrinjal\t1.00\tHigh\tpaste link\tSmall long purple variety; firm and glossy
2026-02-17\tTomato\t1.50\tMedium\tpaste link\tMix of ripe red and unripe green
2026-02-17\tPalak\t1.50\tHigh\tpaste link\tFresh leafy greens
4/26/2026\tBeetroot\t1.00\tHigh\thttps://drive.google.com/file/d/1ji7RSm2VeDU1SmRtnMzEOmLtj2JKUTP-/view?usp=drive_link\t
4/26/2026\tOkra\t2.60\tHigh\tpaste link\t
4/26/2026\tTomato\t2.75\tHigh\tpaste link\tCherry/yellow variety, ripe
4/26/2026\tCarrot\t17.00\tHigh\tpaste link\tRed Indian variety, big haul
4/26/2026\tGuava\t6.00\tMedium\thttps://drive.google.com/file/d/1jaZoxmvvzxeifxU3caaooBnLkpFZ3Jeu/view?usp=drive_link\tGreen stage, some surface marks
1-May-2026\tCorn\t10.00\tHigh\thttps://drive.google.com/file/d/1Uy-Ir5L2zSjc9SADpIqIcHY0_byX8KLQ/view?usp=drive_link\t
2026-05-06\tPalak\t2.25\tHigh\thttps://drive.google.com/file/d/1EbDI7po0A7p-yC_b2NjV5XF8UfPWZ-MG/view?usp=sharing\tFresh leafy greens, vibrant dark green, no wilting
2026-05-06\tOkra\t3.00\tHigh\t\tTender green pods, uniform size, freshly picked
2026-05-06\tTomato\t6.50\tMedium\t\tCherry tomatoes, mixed ripening — red, orange, yellow-green stages
2026-05-06\tGuava\t21.50\tHigh\t\tLarge firm green guavas, peak harvest, excellent size
2026-05-06\tBrinjal\t5.00\tHigh\t\tDark purple, glossy skin, small-medium size, firm
2026-05-06\tCapsicum\t0.40\tHigh\t\tSmall green capsicums, limited quantity
5/17/2026\tBrinjal\t2.00\tHigh\thttps://drive.google.com/file/d/1Dww_QBFc48dTfdLkNbdnaAdmFNv6O6V3/view?usp=drive_link\t
5/17/2026\tTomato\t0.30\tHigh\tpaste link\t
5/17/2026\tCucumber (Kheera)\t1.00\tHigh\tpaste link\t
5/17/2026\tOkra\t2.00\tHigh\tpaste link\t
5/17/2026\tPalak\t1.50\tHigh\tpaste link\t
5/17/2026\tDhaniya\t0.18\tHigh\tpaste link\t
5/17/2026\tGuava\t4.50\tHigh\tpaste link\t
5/22/2026\tOkra\t1.00\tHigh\t\t
5/22/2026\tBrinjal\t1.30\tHigh\t\t
5/22/2026\tCoriander\t0.15\tHigh\t\t
5/22/2026\tGreen Pepper (Shimla Mirch)\t0.50\tHigh\t\t
5/27/2026\tBrinjal\t1.60\tHigh\thttps://drive.google.com/file/d/1-EBZj9ockBAuZJA213chuqS82qPdV46G/view?usp=drive_link\t
5/27/2026\tOkra\t1.60\tHigh\t\t
5/27/2026\tCow Pea\t1.80\tHigh\t\t
6/7/2026\tOkra\t1.70\tHigh\t\t
6/7/2026\tBrinjal\t1.20\tHigh\t\t
6/3/2026\tOkra\t1.50\tHigh\t\t
6/3/2026\tBrinjal\t3.50\tHigh\t\t
6/18/2026\tBrinjal\t1.25\tHigh\t\t
6/18/2026\tOkra\t3.50\tHigh\t\t
6/22/2026\tOkra\t3.00\tHigh\t\t
6/22/2026\tCow Pea\t0.25\tHigh\t\t
7/2/2026\tOkra\t3.50\tHigh\t\t
7/2/2026\tPeanuts\t2.50\tHigh\t\t
`.trim();

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Parse the sheet's three date formats into a UTC Date. */
function parseDate(raw: string): Date {
  const s = raw.trim();
  let y: number, m: number, d: number;

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    [y, m, d] = s.split('-').map(Number) as [number, number, number];
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const [mm, dd, yy] = s.split('/').map(Number) as [number, number, number];
    y = yy; m = mm; d = dd;
  } else if (/^\d{1,2}-[A-Za-z]{3,}-\d{4}$/.test(s)) {
    const [dd, mon, yy] = s.split('-');
    y = Number(yy); m = MONTHS[mon.slice(0, 3).toLowerCase()]; d = Number(dd);
  } else {
    throw new Error(`Unrecognised date: "${raw}"`);
  }
  if (!m) throw new Error(`Unrecognised month in: "${raw}"`);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "Cucumber (Kheera)" → "Cucumber"; trims whitespace. */
function cleanCropName(raw: string): string {
  return raw.replace(/\s*\(.*\)\s*$/, '').trim();
}

function isRealUrl(cell: string): boolean {
  return /^https?:\/\//i.test(cell.trim());
}

async function main() {
  const slug = process.argv[2] || 'kovana';
  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run prisma:seed first`);
  console.log(`Importing into: ${farm.name}`);

  let imported = 0, skipped = 0, photos = 0;

  for (const line of RAW.split('\n')) {
    const [dateRaw, cropRaw, kgRaw, qualityRaw, photoRaw = '', notesRaw = ''] = line.split('\t');

    const harvestDate = parseDate(dateRaw);
    const weightKg = Number(kgRaw);
    const quality = qualityRaw.trim().toUpperCase() as HarvestQuality;
    const cropName = cleanCropName(cropRaw);
    const notes = notesRaw.trim() || null;

    // Resolve crop: canonical name → alias → create new
    let crop = await prisma.crop.findFirst({
      where: { farmId: farm.id, name: { equals: cropName, mode: 'insensitive' } },
    });
    if (!crop) {
      const alias = await prisma.cropAlias.findFirst({
        where: { alias: { equals: cropName, mode: 'insensitive' }, crop: { farmId: farm.id } },
        include: { crop: true },
      });
      crop = alias?.crop ?? null;
    }
    if (!crop) {
      crop = await prisma.crop.create({
        data: { farmId: farm.id, name: cropName, category: 'OTHER', baselineKg: 0 },
      });
      console.log(`  + created new crop: ${cropName}`);
    }

    // Dedupe: skip if this exact harvest already exists
    const existing = await prisma.harvest.findFirst({
      where: { farmId: farm.id, cropId: crop.id, harvestDate, weightKg },
    });
    if (existing) { skipped++; continue; }

    const created = await prisma.harvest.create({
      data: {
        farmId: farm.id,
        cropId: crop.id,
        harvestDate,
        weightKg,
        quality,
        notes,
      },
    });

    if (isRealUrl(photoRaw)) {
      await prisma.harvestPhoto.create({
        data: { harvestId: created.id, url: photoRaw.trim(), source: 'GOOGLE_DRIVE' },
      });
      photos++;
    }
    imported++;
  }

  console.log(`✓ Imported ${imported} harvests (${photos} photos), skipped ${skipped} already-present rows`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
