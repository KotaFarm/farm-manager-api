/**
 * One-time import of the AppSheet "Customer" and "Sale" tabs.
 *
 *   npm run import:sales -- --file "<path>/Kota Farm Activities (2026).xlsx" [--farm kovana] [--dry-run]
 *
 * Run `npm run prisma:deploy && npm run prisma:seed` first. Uses DATABASE_URL.
 *
 * - Safe to re-run: customers are keyed "appsheet:customer:<ID>", sales
 *   "appsheet:sale:<ID>"; anything already imported is skipped.
 * - Customers with the same phone number become one customer.
 * - Crop IDs are looked up in the Crops tab and matched to our crops by
 *   name or alias; unknown crops are created.
 * - --dry-run prints what would happen and writes nothing.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { cropsByAppSheetId, readTab } from './import/appsheet';
import { cropResolver } from './import/crops-db';
import { arg } from './import/files';
import { planCustomers, planSales } from './import/sales';

const prisma = new PrismaClient();

async function main() {
  const file = arg('file');
  if (!file) throw new Error('Usage: npm run import:sales -- --file <workbook.xlsx> [--farm kovana] [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const slug = arg('farm') ?? 'kovana';

  const farm = await prisma.farm.findUnique({ where: { slug } });
  if (!farm) throw new Error(`Farm "${slug}" not found — run npm run prisma:seed first`);

  const [customerRows, saleRows, cropRows, existingCustomers, existingSales] = await Promise.all([
    readTab(file, 'Customer'),
    readTab(file, 'Sale'),
    readTab(file, 'Crops'),
    prisma.customer.findMany({ where: { farmId: farm.id, clientId: { startsWith: 'appsheet:' } }, select: { id: true, clientId: true } }),
    prisma.sale.findMany({ where: { farmId: farm.id, clientId: { startsWith: 'appsheet:' } }, select: { clientId: true } }),
  ]);
  const { customers, byAppSheetId } = planCustomers(customerRows);
  const { sales, unknownCustomers } = planSales(saleRows, cropsByAppSheetId(cropRows), byAppSheetId);
  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${customerRows.length} AppSheet customers, ${saleRows.length} sales.`);
  if (unknownCustomers.length) {
    console.log(`✗ Sales point at customers not in the Customer tab: ${unknownCustomers.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const customerIds = new Map<string, bigint>(existingCustomers.map((c) => [c.clientId as string, c.id]));
  let newCustomers = 0;
  for (const [i, c] of customers.entries()) {
    if (customerIds.has(c.clientId)) continue;
    const id = dryRun
      ? BigInt(-1 - i)
      : (await prisma.customer.create({ data: { farmId: farm.id, name: c.name, phone: c.phone, location: c.location, clientId: c.clientId } })).id;
    customerIds.set(c.clientId, id);
    newCustomers++;
  }
  const merged = customers.filter((c) => c.appSheetIds.length > 1);

  const crops = await cropResolver(prisma, farm.id, dryRun);
  const done = new Set(existingSales.map((s) => s.clientId));
  const todo = sales.filter((s) => !done.has(s.clientId));
  let total = 0;
  for (const s of todo) {
    const cropId = s.cropName ? await crops.resolve(s.cropName) : null;
    if (!dryRun) {
      await prisma.sale.create({
        data: {
          farmId: farm.id, saleDate: s.saleDate, cropId, quantityKg: s.quantityKg, amountInr: s.amountInr,
          customerId: s.customerClientId ? customerIds.get(s.customerClientId) : null, clientId: s.clientId,
        },
      });
    }
    total += s.amountInr;
  }

  console.log(`✓ ${dryRun ? 'Would add' : 'Added'} ${newCustomers} customers (${customers.length - newCustomers} already there).`);
  for (const c of merged) console.log(`  Merged ${c.appSheetIds.length} AppSheet rows with phone ${c.phone} into "${c.name}".`);
  console.log(`✓ ${dryRun ? 'Would import' : 'Imported'} ${todo.length} sales worth ₹${Math.round(total * 100) / 100}, skipped ${sales.length - todo.length} already imported.`);
  if (crops.created.length) console.log(`  New crops: ${[...new Set(crops.created)].join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
