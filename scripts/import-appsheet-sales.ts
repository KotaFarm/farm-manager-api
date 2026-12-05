/**
 * One-time import of the AppSheet "Customer" and "Sale" tabs.
 *
 *   npm run import:sales -- --file "<path>/Kota Farm Activities (2026).xlsx" [--farm kovana] [--dry-run]
 *
 * Run `npm run prisma:deploy && npm run prisma:seed` first. Uses DATABASE_URL.
 *
 * - Safe to re-run, and run daily as a sync: customers are keyed
 *   "appsheet:customer:<ID>", sales "appsheet:sale:<ID>". Later runs add new
 *   rows and update ones changed in AppSheet, except rows edited in the app.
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
import { changes, isEmpty } from './import/sync';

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
    prisma.customer.findMany({
      where: { farmId: farm.id, clientId: { startsWith: 'appsheet:' } },
      select: { id: true, clientId: true, name: true, phone: true, location: true, updatedBy: true },
    }),
    prisma.sale.findMany({
      where: { farmId: farm.id, clientId: { startsWith: 'appsheet:' } },
      select: { id: true, clientId: true, saleDate: true, cropId: true, quantityKg: true, amountInr: true, customerId: true, updatedBy: true },
    }),
  ]);
  const { customers, byAppSheetId } = planCustomers(customerRows);
  const { sales, unknownCustomers } = planSales(saleRows, cropsByAppSheetId(cropRows), byAppSheetId);
  console.log(`${dryRun ? 'DRY RUN — nothing is written. ' : ''}Farm: ${farm.name}. ${customerRows.length} AppSheet customers, ${saleRows.length} sales.`);
  if (unknownCustomers.length) {
    console.log(`✗ Sales point at customers not in the Customer tab: ${unknownCustomers.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  // Rows someone edited in the new app (updatedBy set) are left alone.
  const stats = { customers: { created: 0, updated: 0, kept: 0 }, sales: { created: 0, updated: 0, kept: 0 } };
  const oldCustomers = new Map(existingCustomers.map((c) => [c.clientId as string, c]));
  const customerIds = new Map<string, bigint>(existingCustomers.map((c) => [c.clientId as string, c.id]));
  for (const [i, c] of customers.entries()) {
    const old = oldCustomers.get(c.clientId);
    const data = { name: c.name, phone: c.phone, location: c.location };
    if (!old) {
      const id = dryRun ? BigInt(-1 - i) : (await prisma.customer.create({ data: { farmId: farm.id, ...data, clientId: c.clientId } })).id;
      customerIds.set(c.clientId, id);
      stats.customers.created++;
      continue;
    }
    const diff = changes(old, data);
    if (isEmpty(diff) || old.updatedBy) stats.customers.kept++;
    else {
      stats.customers.updated++;
      if (!dryRun) await prisma.customer.update({ where: { id: old.id }, data: { ...diff, version: { increment: 1 } } });
    }
  }
  const merged = customers.filter((c) => c.appSheetIds.length > 1);

  const crops = await cropResolver(prisma, farm.id, dryRun);
  const oldSales = new Map(existingSales.map((x) => [x.clientId as string, x]));
  let total = 0;
  for (const s of sales) {
    const cropId = s.cropName ? await crops.resolve(s.cropName) : null;
    const data = {
      saleDate: s.saleDate, cropId, quantityKg: s.quantityKg, amountInr: s.amountInr,
      customerId: s.customerClientId ? customerIds.get(s.customerClientId) ?? null : null,
    };
    total += s.amountInr;
    const old = oldSales.get(s.clientId);
    if (!old) {
      stats.sales.created++;
      if (!dryRun) await prisma.sale.create({ data: { farmId: farm.id, ...data, clientId: s.clientId } });
      continue;
    }
    const diff = changes(old, data);
    if (isEmpty(diff) || old.updatedBy) stats.sales.kept++;
    else {
      stats.sales.updated++;
      if (!dryRun) await prisma.sale.update({ where: { id: old.id }, data: { ...diff, version: { increment: 1 } } });
    }
  }

  const add = dryRun ? 'would add' : 'added';
  const upd = dryRun ? 'would update' : 'updated';
  console.log(`✓ Customers: ${add} ${stats.customers.created}, ${upd} ${stats.customers.updated}, ${stats.customers.kept} unchanged or edited in the app.`);
  if (merged.length) console.log(`  ${merged.length} customer(s) appeared twice with the same phone number and were merged.`);
  console.log(`✓ Sales: ${add} ${stats.sales.created}, ${upd} ${stats.sales.updated}, ${stats.sales.kept} unchanged or edited in the app. Sheet total ₹${Math.round(total * 100) / 100}.`);
  if (crops.created.length) console.log(`  New crops: ${[...new Set(crops.created)].join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
