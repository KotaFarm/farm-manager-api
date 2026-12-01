import { describe, expect, it } from 'vitest';
import { planCustomers, planSales, tidyName } from '../../../scripts/import/sales';

describe('AppSheet Sales import', () => {
  it('tidies names', () => {
    expect(tidyName('  Asha ( VILLAGE )  ')).toBe('Asha (VILLAGE)');
  });

  it('merges customers that share a phone number, first row wins', () => {
    const { customers, byAppSheetId } = planCustomers([
      { ID: 'aaaa0001', Name: 'Asha ( VILLAGE)', Phone: 9000000001, Location: null },
      { ID: 'aaaa0002', Name: 'Asha Devi', Phone: '+91 90000 00001', Location: 'Village' },
      { ID: 'aaaa0003', Name: 'Ravi', Phone: '9000000002', Location: 'Kota' },
      { ID: 'nophone1', Name: 'Walk-in Ravi', Phone: null, Location: null },
      { ID: 'nophone2', Name: 'Walk-in Ravi', Phone: null, Location: null },
      { ID: null, Name: 'no id' },
      { ID: 'noname', Name: '  ' },
    ]);
    expect(customers).toEqual([
      { clientId: 'appsheet:customer:aaaa0001', name: 'Asha (VILLAGE)', phone: '9000000001', location: 'Village', appSheetIds: ['aaaa0001', 'aaaa0002'] },
      { clientId: 'appsheet:customer:aaaa0003', name: 'Ravi', phone: '9000000002', location: 'Kota', appSheetIds: ['aaaa0003'] },
      { clientId: 'appsheet:customer:nophone1', name: 'Walk-in Ravi', phone: null, location: null, appSheetIds: ['nophone1'] },
      { clientId: 'appsheet:customer:nophone2', name: 'Walk-in Ravi', phone: null, location: null, appSheetIds: ['nophone2'] },
    ]);
    expect(byAppSheetId.get('aaaa0002')).toBe('appsheet:customer:aaaa0001');
  });

  it('plans sales with crop names, rounded numbers and customers', () => {
    const crops = new Map([['9', 'Cowpea']]);
    const customers = new Map([['aaaa0001', 'appsheet:customer:aaaa0001']]);
    const { sales, unknownCustomers } = planSales(
      [
        { ID: '1a9ba323', Crop: 9, 'Quantity (Kg)': 0.875, 'Total Sale (INR)': 50, Date: new Date('2026-08-15T00:00:00Z'), 'Customer ID': 'aaaa0001' },
        { ID: 'b', Crop: 'Napier Grass', 'Quantity (Kg)': null, 'Total Sale (INR)': '0', Date: '9/30/2026', 'Customer ID': null },
        { ID: 'c', Crop: null, 'Quantity (Kg)': 0, 'Total Sale (INR)': 10, Date: '9/30/2026', 'Customer ID': 'gone' },
      ],
      crops,
      customers,
    );
    expect(sales).toEqual([
      { clientId: 'appsheet:sale:1a9ba323', saleDate: new Date('2026-08-15T00:00:00Z'), cropName: 'Cowpea', quantityKg: 0.88, amountInr: 50, customerClientId: 'appsheet:customer:aaaa0001' },
      { clientId: 'appsheet:sale:b', saleDate: new Date('2026-09-30T00:00:00Z'), cropName: 'Napier Grass', quantityKg: null, amountInr: 0, customerClientId: null },
      { clientId: 'appsheet:sale:c', saleDate: new Date('2026-09-30T00:00:00Z'), cropName: null, quantityKg: null, amountInr: 10, customerClientId: null },
    ]);
    expect(unknownCustomers).toEqual(['gone']);
  });

  it('refuses rows without an ID or a usable amount', () => {
    expect(() => planSales([{ ID: null }], new Map(), new Map())).toThrow('no ID');
    expect(() => planSales([{ ID: 'x', 'Total Sale (INR)': 'lots', Date: '1/1/2026' }], new Map(), new Map())).toThrow('bad amount');
    expect(() => planSales([{ ID: 'x', 'Total Sale (INR)': -5, Date: '1/1/2026' }], new Map(), new Map())).toThrow('bad amount');
    expect(() => planSales([{ ID: 'x', 'Total Sale (INR)': null, Date: '1/1/2026' }], new Map(), new Map())).toThrow('bad amount');
  });
});
