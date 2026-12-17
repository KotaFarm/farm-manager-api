import {
  applyOps,
  coalesce,
  isLocal,
  localId,
  remap,
  removeRow,
  sortAll,
  touchTree,
  upsert,
  waitsForParent,
  EMPTY,
  type CreateOp,
  type Op,
} from '../../../src/lib/records/ops';
import { base, check, customer, expense, planting, sale, tree } from './fixtures';

const meta = { at: '2026-12-01T06:00:00.000Z', by: 'Asha' };
const create = (over: Partial<CreateOp> & Pick<CreateOp, 'kind' | 'clientId' | 'body'>): CreateOp => ({ type: 'create', key: over.clientId, ...meta, ...over });
const update = (kind: 'sale' | 'customer' | 'planting' | 'tree', id: string, body: Record<string, unknown>, key = `u-${id}`): Op => ({ type: 'update', kind, id, body, key, ...meta });
const del = (kind: 'sale' | 'planting', id: string): Op => ({ type: 'delete', kind, id, key: `d-${id}`, ...meta });

describe('local ids', () => {
  test('records made on the phone get a local id until the server numbers them', () => {
    expect(localId('abc')).toBe('local:abc');
    expect(isLocal('local:abc')).toBe(true);
    expect(isLocal('12')).toBe(false);
    expect(isLocal(null)).toBe(false);
    expect(isLocal(undefined)).toBe(false);
  });
});

describe('coalesce', () => {
  const newSale = create({ kind: 'sale', clientId: 'c1', body: { amountInr: 100, saleDate: '2026-12-01' } });

  test('creates queue up', () => {
    expect(coalesce([], newSale)).toEqual([newSale]);
  });

  test('editing a record not sent yet changes what will be sent (and clears a refusal)', () => {
    const stuck = { ...newSale, error: 'bad', stuck: true };
    const other = update('sale', '5', { notes: 'y' });
    const ops = coalesce([stuck, other], update('sale', 'local:c1', { amountInr: 150 }));
    expect(ops).toHaveLength(2);
    expect(ops[1]).toBe(other);
    expect(ops[0]).toMatchObject({ type: 'create', body: { amountInr: 150, saleDate: '2026-12-01' }, stuck: false, error: undefined });
  });

  test('two edits of a sent record become one; edits of others stay apart', () => {
    let ops = coalesce([], update('sale', '5', { amountInr: 1 }));
    ops = coalesce(ops, update('sale', '5', { notes: 'x' }, 'u2'));
    ops = coalesce(ops, update('customer', '5', { name: 'R' }, 'u3'));
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ body: { amountInr: 1, notes: 'x' } });
  });

  test('photos with edits add up, whether the record is sent or not', () => {
    const a = { uri: 'file://a', mimeType: 'image/jpeg' };
    const b = { uri: 'file://b', mimeType: 'image/jpeg' };
    const newPlanting = create({ kind: 'planting', clientId: 'p1', body: { cropId: '1' }, photos: [a] });
    let ops = coalesce([newPlanting], { ...update('planting', 'local:p1', { status: 'FINISHED' }), photos: [b] } as Op);
    expect(ops[0]).toMatchObject({ type: 'create', photos: [a, b] });
    ops = coalesce([], { ...update('planting', '3', { stillGrowing: true }), photos: [a] } as Op);
    ops = coalesce(ops, { ...update('planting', '3', { status: 'FINISHED' }), photos: [b] } as Op);
    ops = coalesce(ops, update('planting', '3', { notes: 'x' }));
    expect(ops).toEqual([expect.objectContaining({ photos: [a, b], body: { stillGrowing: true, status: 'FINISHED', notes: 'x' } })]);
    // A create without photos takes an edit's photos.
    expect(coalesce([create({ kind: 'planting', clientId: 'p2', body: {} })], { ...update('planting', 'local:p2', {}), photos: [b] } as Op)[0]).toMatchObject({ photos: [b] });
    // Waiting photos show after the record's own.
    const shown = applyOps(base({ plantings: [planting({ photos: [{ url: 'https://p/1.jpg', caption: null }] })] }), [{ ...update('planting', '3', {}), photos: [{ ...a, uploadedUrl: 'https://u/a' }, { ...b, caption: 'Bill.pdf' }] } as Op]);
    expect(shown.data.plantings[0].photos).toEqual([{ url: 'https://p/1.jpg', caption: null }, { url: 'https://u/a', caption: null }, { url: 'file://b', caption: 'Bill.pdf' }]);
    const bare = applyOps(base({ customers: [customer()] }), [{ ...update('customer', '7', {}), photos: [a] } as Op]);
    expect((bare.data.customers[0] as unknown as { photos: unknown[] }).photos).toEqual([{ url: 'file://a', caption: null }]);
  });

  test('an edit pointing at an unknown local id is queued as is', () => {
    expect(coalesce([], update('sale', 'local:gone', { amountInr: 1 }))).toHaveLength(1);
  });

  test('deleting a record not sent yet drops it and its edits; deleting a sent one drops its edits', () => {
    const ops = coalesce([newSale, update('sale', 'local:c1', { notes: 'x' }, 'u9')], del('sale', 'local:c1'));
    expect(ops).toEqual([]);
    const sent = coalesce([update('sale', '5', { notes: 'x' })], del('sale', '5'));
    expect(sent).toEqual([expect.objectContaining({ type: 'delete', id: '5' })]);
  });
});

describe('remap and waiting on a parent', () => {
  test('later changes point at the real id once the server numbers a record', () => {
    const ops: Op[] = [
      update('customer', 'local:k', { name: 'A' }),
      create({ kind: 'sale', clientId: 's', body: { customerId: 'local:k', amountInr: 1 } }),
      create({ kind: 'check', clientId: 'ch', parentId: 'local:k', body: {} }),
      update('sale', '5', { treeId: 'local:k', customerId: 'local:k' }),
      update('sale', '6', { notes: 'x' }),
    ];
    const out = remap(ops, 'local:k', '77');
    expect(out[0]).toMatchObject({ id: '77' });
    expect((out[1] as CreateOp).body.customerId).toBe('77');
    expect((out[2] as CreateOp).parentId).toBe('77');
    expect(out[3]).toMatchObject({ body: { treeId: '77', customerId: '77' } });
    expect(out[4]).toEqual(ops[4]);
  });

  test('a change waits while it points at a record the server has not numbered', () => {
    expect(waitsForParent(create({ kind: 'check', clientId: 'a', parentId: 'local:t', body: {} }))).toBe(true);
    expect(waitsForParent(create({ kind: 'sale', clientId: 'a', body: { customerId: 'local:k' } }))).toBe(true);
    expect(waitsForParent(create({ kind: 'sale', clientId: 'a', body: { customerId: '7' } }))).toBe(false);
    expect(waitsForParent(update('sale', 'local:x', {}))).toBe(true);
    expect(waitsForParent(update('sale', '5', { customerId: 'local:k' }))).toBe(true);
    expect(waitsForParent(update('sale', '5', { customerId: '7' }))).toBe(false);
    expect(waitsForParent(del('sale', '5'))).toBe(false);
  });
});

describe('applyOps: what the screens show', () => {
  test('nothing waiting: the base copy, sorted', () => {
    const shown = applyOps(base(), []);
    expect(shown.data.sales).toEqual([sale()]);
    expect(shown.pending.size).toBe(0);
  });

  test('a new sale shows at once, with crop, buyer and who added it', () => {
    const op = create({ kind: 'sale', clientId: 'n1', body: { saleDate: '2026-12-01', amountInr: 500, cropId: '1', customerId: '7', notes: '' } });
    const shown = applyOps(base(), [op]);
    expect(shown.data.sales[0]).toMatchObject({
      id: 'local:n1', amountInr: 500, crop: { id: '1', name: 'Okra', localName: 'भिंडी' }, customer: { id: '7', name: 'Ravi' },
      notes: null, enteredByLabel: 'Asha', editedByLabel: null, quantityKg: null,
    });
    expect(shown.pending.has('local:n1')).toBe(true);
  });

  test('unknown crop, zone or buyer shows a dash; null clears', () => {
    const shown = applyOps(base(), [
      create({ kind: 'planting', clientId: 'p1', body: { sowDate: '2026-12-01', cropId: '99', zoneId: '98' }, photos: [{ uri: 'file://a', mimeType: 'image/jpeg' }, { uri: 'file://b', mimeType: 'image/jpeg', uploadedUrl: 'https://u/b', caption: 'Full' }] }),
      update('sale', '5', { customerId: '55', cropId: null, quantityKg: undefined }),
      update('planting', '3', { zoneId: null }),
    ]);
    expect(applyOps(base(), [update('sale', '5', { customerId: null })]).data.sales[0].customer).toBeNull();
    const p = shown.data.plantings.find((x) => x.id === 'local:p1');
    expect(p).toMatchObject({ crop: { name: '—', localName: null }, zone: { name: '—' }, status: null });
    expect(p?.photos).toEqual([{ url: 'file://a', caption: null }, { url: 'https://u/b', caption: 'Full' }]);
    expect(shown.data.sales[0]).toMatchObject({ customer: { id: '55', name: '—' }, crop: null, quantityKg: 4, editedByLabel: 'Asha' });
    expect(shown.data.plantings.find((x) => x.id === '3')?.zone).toBeNull();
  });

  test('customers, trees and checks; a check moves its tree and health', () => {
    const shown = applyOps(base(), [
      create({ kind: 'customer', clientId: 'k1', body: { name: 'Asha' } }),
      create({ kind: 'tree', clientId: 't1', body: { tag: 'S-010', cropId: '40' } }),
      create({ kind: 'check', clientId: 'ch1', parentId: '9', body: { checkDate: '2026-12-01', health: 'UNHEALTHY' } }),
      create({ kind: 'check', clientId: 'ch2', parentId: '9', body: { checkDate: '2026-10-01' }, by: null }),
    ]);
    expect(shown.data.customers.map((c) => c.name)).toEqual(['Asha', 'Ravi']);
    expect(shown.data.customers[0]).toMatchObject({ active: true, phone: null });
    expect(shown.data.trees.map((t) => t.tag)).toEqual(['S-001', 'S-010']);
    expect(shown.data.trees[0]).toMatchObject({ lastCheckDate: '2026-12-01', health: 'UNHEALTHY' });
    expect(shown.data.checks[0]).toMatchObject({ id: 'local:ch1', treeId: '9', enteredByLabel: 'Asha' });
    expect(shown.data.checks.find((k) => k.id === 'local:ch2')?.enteredByLabel).toBe('You');
  });

  test('expenses: a new one shows at once with its bill; newest day first, then newest saved', () => {
    const shown = applyOps(
      base({ expenses: [expense({ id: '1', spentOn: '2026-11-01', createdAt: '2026-11-01T08:00:00.000Z' }), expense({ id: '2', spentOn: '2026-11-01', createdAt: '2026-11-01T09:00:00.000Z' })] }),
      [create({ kind: 'expense', clientId: 'e1', body: { spentOn: '2026-12-01', amountInr: 90, category: 'fuel' }, photos: [{ uri: 'file://b', mimeType: 'image/jpeg' }] })],
    );
    expect(shown.data.expenses.map((e) => e.id)).toEqual(['local:e1', '2', '1']);
    expect(shown.data.expenses[0]).toMatchObject({ amountInr: 90, paid: true, fromSheet: false, notes: null });
    expect(shown.data.expenses[0].photos).toHaveLength(1);
  });

  test('a create the server already has shows the server copy, still pending', () => {
    const shown = applyOps(base(), [create({ kind: 'sale', clientId: 'sale-client-1', body: { amountInr: 1 } })]);
    expect(shown.data.sales).toHaveLength(1);
    expect(shown.pending.has('5')).toBe(true);
  });

  test('deletes hide the record; refused changes carry their reason', () => {
    const shown = applyOps(base(), [del('sale', '5'), { ...update('planting', '3', { notes: 'x' }), error: 'Unknown crop', stuck: true }]);
    expect(shown.data.sales).toEqual([]);
    expect(shown.errors.get('3')).toBe('Unknown crop');
  });
});

describe('helpers', () => {
  test('sort: newest first by day then time; trees by tag, numbers in order; customers A–Z', () => {
    const d = sortAll({
      ...EMPTY,
      sales: [sale({ id: 'a', saleDate: '2026-11-01' }), sale({ id: 'b', saleDate: '2026-11-02T00:00:00.000Z' }), sale({ id: 'c', saleDate: '2026-11-02', createdAt: '2026-12-01T00:00:00.000Z' })],
      plantings: [planting({ id: 'a', sowDate: '2026-01-01' }), planting({ id: 'b', sowDate: '2026-02-01' }), planting({ id: 'c', sowDate: '2026-02-01', createdAt: '2027-01-01T00:00:00.000Z' })],
      checks: [check({ id: 'a', checkDate: '2026-01-01' }), check({ id: 'b', checkDate: '2026-03-01' }), check({ id: 'c', checkDate: '2026-03-01', createdAt: '2027-01-01T00:00:00.000Z' })],
      trees: [tree({ tag: 'S-10' }), tree({ tag: 'S-9' })],
      customers: [customer({ name: 'Zed' }), customer({ name: 'Amy' })],
    });
    expect(d.sales.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(d.plantings.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(d.checks.map((s) => s.id)).toEqual(['c', 'b', 'a']);
    expect(d.trees.map((t) => t.tag)).toEqual(['S-9', 'S-10']);
    expect(d.customers.map((c) => c.name)).toEqual(['Amy', 'Zed']);
  });

  test('touchTree keeps the newer check date and the old health when none is given', () => {
    const trees = [tree(), tree({ id: '2', lastCheckDate: null })];
    expect(touchTree(trees, '9', '2026-01-01')[0]).toMatchObject({ lastCheckDate: '2026-11-27T00:00:00.000Z', health: 'HEALTHY' });
    expect(touchTree(trees, '2', '2026-01-01')[1]).toMatchObject({ lastCheckDate: '2026-01-01' });
  });

  test('upsert replaces by id or clientId; removeRow drops by id', () => {
    const d = upsert(base(), 'sale', sale({ id: '50', amountInr: 9 }));
    expect(d.sales.map((s) => s.id)).toEqual(['50']);
    const d2 = upsert(base(), 'customer', { id: '8', clientId: null });
    expect(d2.customers).toHaveLength(2);
    expect(removeRow(base(), 'planting', '3').plantings).toEqual([]);
  });
});
