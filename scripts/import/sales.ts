/**
 * Turns the AppSheet "Customer" and "Sale" tabs into customers and sales.
 * Pure: no database. scripts/import-appsheet-sales.ts does the I/O.
 */
import { type Row, cropNameFor, parseDate, text } from './appsheet';

export interface PlannedCustomer {
  clientId: string;
  name: string;
  phone: string | null;
  location: string | null;
  /** AppSheet IDs merged into this customer (same phone number). */
  appSheetIds: string[];
}

export interface PlannedSale {
  clientId: string;
  saleDate: Date;
  /** AppSheet crop name, or null when the row has no crop. */
  cropName: string | null;
  quantityKg: number | null;
  amountInr: number;
  /** clientId of the planned customer, or null for walk-in sales. */
  customerClientId: string | null;
}

/** "Asha ( VILLAGE)" → "Asha (VILLAGE)". */
export function tidyName(s: string): string {
  return s.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+/g, ' ').trim();
}

/** Digits only, so "+91 90000 00001" and "9000000001" match. */
function phoneKey(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10);
}

/**
 * One customer per phone number: AppSheet has the same person twice
 * (the same name spelt two ways, one number). The first row
 * wins; later rows with that number fold into it.
 */
export function planCustomers(rows: Row[]): { customers: PlannedCustomer[]; byAppSheetId: Map<string, string> } {
  const customers: PlannedCustomer[] = [];
  const byPhone = new Map<string, PlannedCustomer>();
  const byAppSheetId = new Map<string, string>();
  for (const r of rows) {
    const id = text(r['ID']);
    const name = tidyName(text(r['Name']));
    if (!id || !name) continue;
    const phone = text(r['Phone']) || null;
    const key = phone ? phoneKey(phone) : null;
    const same = key ? byPhone.get(key) : undefined;
    if (same) {
      same.appSheetIds.push(id);
      same.location ??= text(r['Location']) || null;
      byAppSheetId.set(id, same.clientId);
      continue;
    }
    const c: PlannedCustomer = { clientId: `appsheet:customer:${id}`, name, phone, location: text(r['Location']) || null, appSheetIds: [id] };
    customers.push(c);
    if (key) byPhone.set(key, c);
    byAppSheetId.set(id, c.clientId);
  }
  return { customers, byAppSheetId };
}

/** Plan every Sale row. Unknown customer IDs are reported, not guessed. */
export function planSales(
  rows: Row[],
  cropsById: Map<string, string>,
  customerByAppSheetId: Map<string, string>,
): { sales: PlannedSale[]; unknownCustomers: string[] } {
  const unknown = new Set<string>();
  const sales = rows.map((r): PlannedSale => {
    const id = text(r['ID']);
    if (!id) throw new Error(`A Sale row has no ID: ${JSON.stringify(r)}`);
    const amountInr = Number(r['Total Sale (INR)']);
    if (!Number.isFinite(amountInr) || amountInr < 0 || text(r['Total Sale (INR)']) === '') {
      throw new Error(`Sale ${id}: bad amount "${text(r['Total Sale (INR)'])}"`);
    }
    const qty = text(r['Quantity (Kg)']);
    const customerId = text(r['Customer ID']);
    const customerClientId = customerId ? customerByAppSheetId.get(customerId) ?? null : null;
    if (customerId && !customerClientId) unknown.add(customerId);
    return {
      clientId: `appsheet:sale:${id}`,
      saleDate: parseDate(r['Date']),
      cropName: text(r['Crop']) ? cropNameFor(r['Crop'], cropsById) : null,
      quantityKg: qty && Number(qty) > 0 ? Math.round(Number(qty) * 100) / 100 : null,
      amountInr: Math.round(amountInr * 100) / 100,
      customerClientId,
    };
  });
  return { sales, unknownCustomers: [...unknown] };
}
