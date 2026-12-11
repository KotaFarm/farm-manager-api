import type { Collections } from '../../../src/lib/records/ops';
import type { CustomerView, ExpenseView, PlantingView, SaleView, TreeCheckView, TreeView } from '../../../src/lib/types';

const audit = { createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z', enteredByLabel: 'Gagan', editedByLabel: null };

export const okra = { id: '1', name: 'Okra', localName: 'भिंडी', category: 'VEGETABLE' };
export const neem = { id: '40', name: 'Neem', localName: 'नीम', category: 'TREE' };
export const beds = { id: '10', name: 'Vegetable Beds', crop: null };

export function sale(over: Partial<SaleView> = {}): SaleView {
  return {
    ...audit, id: '5', saleDate: '2026-11-30T00:00:00.000Z', crop: { id: '1', name: 'Okra', localName: 'भिंडी' }, quantityKg: 4,
    amountInr: 240, customer: { id: '7', name: 'Ravi' }, notes: null, clientId: 'sale-client-1', ...over,
  };
}

export function customer(over: Partial<CustomerView> = {}): CustomerView {
  return { ...audit, id: '7', name: 'Ravi', phone: '9876500011', location: 'Kota', active: true, ...over };
}

export function planting(over: Partial<PlantingView> = {}): PlantingView {
  return {
    ...audit, id: '3', sowDate: '2026-11-20T00:00:00.000Z', crop: { id: '1', name: 'Okra', localName: 'भिंडी' }, zone: { id: '10', name: 'Vegetable Beds' },
    method: 'OWN_SEED', status: 'GROWING', seedKg: 0.12, saplings: null, notes: null, clientId: null, photos: [], ...over,
  };
}

export function tree(over: Partial<TreeView> = {}): TreeView {
  return {
    ...audit, id: '9', tag: 'S-001', crop: { id: '40', name: 'Neem', localName: 'नीम' }, zone: { id: '10', name: 'Vegetable Beds' },
    taggedDate: '2026-09-01T00:00:00.000Z', health: 'HEALTHY', notes: null, lastCheckDate: '2026-11-27T00:00:00.000Z', clientId: null, ...over,
  };
}

export function check(over: Partial<TreeCheckView> = {}): TreeCheckView {
  return {
    id: '11', treeId: '9', checkDate: '2026-11-27T00:00:00.000Z', notes: 'New leaves', clientId: null, enteredByLabel: 'Gagan',
    photos: [{ url: 'https://p/1.jpg' }], createdAt: '2026-11-27T10:00:00.000Z', ...over,
  };
}

export function base(over: Partial<Collections> = {}): Collections {
  return {
    sales: [sale()], customers: [customer()], plantings: [planting()], trees: [tree()], checks: [check()],
    crops: [okra, neem], zones: [beds], expenses: [], ...over,
  };
}

export function expense(over: Partial<ExpenseView> = {}): ExpenseView {
  return {
    ...audit, id: '21', spentOn: '2026-11-30T00:00:00.000Z', amountInr: 1500, category: 'fuel', notes: 'Diesel for the pump',
    paid: true, photos: [], clientId: 'exp-client-1', ...over,
  };
}
