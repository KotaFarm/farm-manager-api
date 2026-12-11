import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, api } from '../../../src/lib/api';
import { uploadPhotos } from '../../../src/lib/outbox';
import { FULL_COPY_MS, RecordsStore, recordsKey, recordsStore, resetStores, STALE_MS } from '../../../src/lib/records/store';
import { setPeekingAs, setPreviewing } from '../../../src/lib/preview';
import { base, check, customer, planting, sale, tree, expense } from './fixtures';

jest.mock('../../../src/lib/outbox', () => ({ uploadPhotos: jest.fn(), photosSaved: jest.fn(async () => undefined) }));
jest.mock('../../../src/lib/driveOriginals', () => ({ sendOriginals: jest.fn(async () => 0) }));
jest.mock('../../../src/lib/api', () => {
  const actual = jest.requireActual('../../../src/lib/api');
  const names = ['records', 'createSale', 'updateSale', 'deleteSale', 'createCustomer', 'updateCustomer', 'createPlanting', 'updatePlanting', 'deletePlanting', 'createTree', 'updateTree', 'createTreeCheck', 'createExpense', 'updateExpense', 'deleteExpense'];
  return { ...actual, api: Object.fromEntries(names.map((n) => [n, jest.fn()])) };
});
const mockApi = api as unknown as Record<string, jest.Mock>;
const mockUpload = uploadPhotos as jest.Mock;

const snapshot = (over = {}) => ({ at: new Date().toISOString(), ...base(), ...over });
const token = jest.fn(async () => 'gtok');

function makeStore() {
  const s = new RecordsStore('f1');
  s.setToken(token);
  return s;
}

beforeEach(async () => {
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockUpload.mockReset().mockResolvedValue([]);
  token.mockClear();
  await AsyncStorage.clear();
  resetStores();
  mockApi.records.mockResolvedValue(snapshot());
});

test('reads the saved copy once, filling gaps from older versions', async () => {
  await AsyncStorage.setItem(recordsKey('f1'), JSON.stringify({ base: { sales: [sale()] } }));
  const s = new RecordsStore('f1');
  const seen = jest.fn();
  const unsub = s.subscribe(seen);
  expect(s.getState().ready).toBe(false);
  await Promise.all([s.load(), s.load()]);
  expect(s.getState()).toMatchObject({ ready: true, syncedAt: null, ops: [] });
  expect(s.getState().data.sales).toHaveLength(1);
  expect(s.getState().data.trees).toEqual([]);
  expect(seen).toHaveBeenCalledTimes(1);
  unsub();
  await s.load();
  expect(seen).toHaveBeenCalledTimes(1);
});

test('without a sign-in it does not send', async () => {
  const s = new RecordsStore('f1');
  await s.sync();
  expect(mockApi.records).not.toHaveBeenCalled();
});

test('fetches a fresh copy when stale, or when asked; not when fresh', async () => {
  const s = makeStore();
  expect(s.isStale()).toBe(true);
  await s.sync();
  expect(mockApi.records).toHaveBeenCalledWith('gtok', 'f1', undefined);
  expect(s.getState()).toMatchObject({ syncing: false, online: true, lastError: null });
  expect(s.getState().data.sales).toHaveLength(1);
  expect(s.isStale()).toBe(false);
  expect(s.isStale(Date.now() + STALE_MS + 1)).toBe(true);
  await s.sync();
  expect(mockApi.records).toHaveBeenCalledTimes(1);
  await s.sync(true);
  expect(mockApi.records).toHaveBeenCalledTimes(2);
  // Saved on the phone for next time.
  expect(JSON.parse((await AsyncStorage.getItem(recordsKey('f1'))) as string).syncedAt).toBeTruthy();
});

test('after the first copy it asks only for changes, and takes the whole copy again daily', async () => {
  // A fixed clock: the copies below are dated, and a real "now" a day later takes the whole copy.
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T10:07:00.000Z'));
  const s = makeStore();
  const first = snapshot({ at: '2026-12-04T10:00:00.000Z', full: true });
  mockApi.records.mockResolvedValueOnce(first);
  await s.sync(true);
  expect(mockApi.records).toHaveBeenLastCalledWith('gtok', 'f1', undefined);
  mockApi.records.mockResolvedValueOnce({
    at: '2026-12-04T10:05:00.000Z', full: false,
    sales: [sale({ id: '6', amountInr: 50 })], customers: [customer({ name: 'Ravi K' })], plantings: [], trees: [], checks: [],
    crops: [], zones: [], deleted: { sales: ['5'], plantings: ['3'] },
  });
  await s.sync(true);
  expect(s.getState().data.expenses).toEqual([]);
  expect(mockApi.records).toHaveBeenLastCalledWith('gtok', 'f1', '2026-12-04T10:00:00.000Z');
  const d = s.getState().data;
  expect(d.sales.map((x) => x.id)).toEqual(['6']);
  expect(d.customers).toEqual([expect.objectContaining({ id: '7', name: 'Ravi K' })]);
  expect(d.plantings).toEqual([]);
  expect(d.trees).toHaveLength(1);
  expect(d.crops).toEqual([]);
  expect(s.getState().syncedAt).toBe('2026-12-04T10:05:00.000Z');
  // A delta answer without a deleted list (older server) still merges.
  mockApi.records.mockResolvedValueOnce({ ...snapshot({ sales: [], customers: [], trees: [], checks: [], plantings: [] }), at: '2026-12-04T10:06:00.000Z', full: false });
  await s.sync(true);
  expect(mockApi.records).toHaveBeenLastCalledWith('gtok', 'f1', '2026-12-04T10:05:00.000Z');
  expect(s.getState().data.sales.map((x) => x.id)).toEqual(['6']);
  // Expenses come and go like sales.
  mockApi.records.mockResolvedValueOnce({
    at: '2026-12-04T10:07:00.000Z', full: false, sales: [], customers: [], plantings: [], trees: [], checks: [], crops: [], zones: [],
    expenses: [expense({ id: '22' }), expense({ id: '23' })], deleted: { sales: [], plantings: [], expenses: [] },
  });
  await s.sync(true);
  mockApi.records.mockResolvedValueOnce({
    at: '2026-12-04T10:08:00.000Z', full: false, sales: [], customers: [], plantings: [], trees: [], checks: [], crops: [], zones: [],
    expenses: [], deleted: { sales: [], plantings: [], expenses: ['22'] },
  });
  await s.sync(true);
  expect(s.getState().data.expenses.map((x) => x.id)).toEqual(['23']);

  // A day after the last whole copy, the whole copy again.
  const later = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T10:00:00.000Z') + FULL_COPY_MS + 1);
  mockApi.records.mockResolvedValueOnce(snapshot({ at: '2026-12-05T10:01:00.000Z' }));
  await s.sync(true);
  expect(mockApi.records).toHaveBeenLastCalledWith('gtok', 'f1', undefined);
  expect(s.getState().data.sales.map((x) => x.id)).toEqual(['5']);
  later.mockRestore();
  // Saved copies from before this kept no fullAt: the next fetch is whole.
  await AsyncStorage.setItem(recordsKey('f2'), JSON.stringify({ base: {}, ops: [], syncedAt: '2026-12-04T10:00:00.000Z' }));
  const old = new RecordsStore('f2');
  old.setToken(token);
  await old.sync(true);
  expect(mockApi.records).toHaveBeenLastCalledWith('gtok', 'f2', undefined);
});

test('an edit carries the version it was made over; a refused one (409) fetches the latest and can be fixed', async () => {
  // Just after the copies below were fetched, so no fresh copy is asked for in between.
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T10:02:00.000Z'));
  const s = makeStore();
  mockApi.records.mockResolvedValueOnce(snapshot({ at: '2026-12-04T10:00:00.000Z', sales: [sale({ version: 2 })] }));
  await s.sync(true);
  mockApi.updateSale.mockRejectedValueOnce(new ApiError('Someone changed this since you opened it.', 409));
  mockApi.records.mockResolvedValueOnce({
    at: '2026-12-04T10:01:00.000Z', full: false, sales: [sale({ version: 3, amountInr: 300 })], customers: [], plantings: [], trees: [], checks: [],
    crops: [], zones: [], deleted: { sales: [], plantings: [] },
  });
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'paid' } }, 'G');
  await s.sync();
  expect(mockApi.updateSale).toHaveBeenCalledWith('gtok', 'f1', '5', { notes: 'paid' }, 2);
  expect(mockApi.records).toHaveBeenCalledTimes(2);
  expect(s.getState().ops[0]).toMatchObject({ stuck: true, version: 2 });
  expect(s.getState().errors.get('5')).toMatch('Someone changed this');
  // Editing it again builds on the copy just fetched.
  mockApi.updateSale.mockResolvedValueOnce(sale({ version: 4, amountInr: 300, notes: 'paid' }));
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'paid' } }, 'G');
  await s.sync();
  expect(mockApi.updateSale).toHaveBeenLastCalledWith('gtok', 'f1', '5', { notes: 'paid' }, 3);
  expect(s.getState().ops).toEqual([]);
  expect(s.getState().data.sales[0]).toMatchObject({ version: 4, notes: 'paid' });
  now.mockRestore();
});

test('calls during a run share it', async () => {
  const s = makeStore();
  const a = s.sync();
  const b = s.sync(true);
  expect(a).toBe(b);
  await a;
  expect(mockApi.records).toHaveBeenCalledTimes(1);
});

test('a change shows at once, then is sent; later changes follow the new id', async () => {
  const s = makeStore();
  await s.sync();
  mockApi.createCustomer.mockResolvedValue(customer({ id: '70', name: 'Asha', clientId: 'k1' }));
  mockApi.createSale.mockResolvedValue(sale({ id: '50', clientId: 's1', customer: { id: '70', name: 'Asha' } }));
  const send = jest.spyOn(s, 'sync');
  await s.change({ type: 'create', kind: 'customer', clientId: 'k1', body: { name: 'Asha' } }, 'Gagan');
  expect(send).toHaveBeenCalled();
  await s.change({ type: 'create', kind: 'sale', clientId: 's1', body: { amountInr: 10, saleDate: '2026-12-01', customerId: 'local:k1' } }, 'Gagan');
  await s.sync();
  await s.sync();
  expect(mockApi.createCustomer).toHaveBeenCalledWith('gtok', 'f1', { name: 'Asha', clientId: 'k1' });
  expect(mockApi.createSale).toHaveBeenCalledWith('gtok', 'f1', { amountInr: 10, saleDate: '2026-12-01', customerId: '70', clientId: 's1' });
  expect(s.getState().ops).toEqual([]);
  expect(s.waiting).toBe(0);
  expect(s.getState().data.sales.map((x) => x.id)).toContain('50');
});

test('each kind goes to its endpoint; checks upload photos and move the tree', async () => {
  const s = makeStore();
  await s.sync();
  mockUpload.mockResolvedValue([{ url: 'https://s/1.jpg', source: 'SUPABASE' }]);
  mockApi.createTreeCheck.mockResolvedValue(check({ id: '12', checkDate: '2026-12-01T00:00:00.000Z', clientId: 'ch' }));
  mockApi.createPlanting.mockResolvedValue(planting({ id: '30', clientId: 'p' }));
  mockApi.createTree.mockResolvedValue(tree({ id: '31', tag: 'S-2', clientId: 't' }));
  mockApi.updateSale.mockResolvedValue(sale({ amountInr: 999 }));
  mockApi.updateCustomer.mockResolvedValue(customer({ name: 'R2' }));
  mockApi.updatePlanting.mockResolvedValue(planting({ notes: 'x' }));
  mockApi.updateTree.mockResolvedValue(tree({ health: 'DEAD', lastCheckDate: '2026-12-01T00:00:00.000Z' }));
  mockApi.deleteSale.mockResolvedValue({ deleted: true });
  mockApi.deletePlanting.mockRejectedValue(new ApiError('Planting not found', 404));
  const photo = { uri: 'file://a.jpg', mimeType: 'image/jpeg' };
  await s.change({ type: 'create', kind: 'check', clientId: 'ch', parentId: '9', body: { checkDate: '2026-12-01', health: 'UNHEALTHY' }, photos: [photo] }, 'G');
  await s.change({ type: 'create', kind: 'planting', clientId: 'p', body: { cropId: '1', sowDate: '2026-12-01' }, photos: [] }, 'G');
  await s.change({ type: 'create', kind: 'tree', clientId: 't', body: { tag: 'S-2' } }, 'G');
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { amountInr: 999 } }, 'G');
  await s.change({ type: 'update', kind: 'customer', id: '7', body: { name: 'R2' } }, 'G');
  await s.change({ type: 'update', kind: 'planting', id: '3', body: { notes: 'x' } }, 'G');
  await s.change({ type: 'update', kind: 'tree', id: '9', body: { health: 'DEAD' } }, 'G');
  await s.change({ type: 'delete', kind: 'sale', id: '5' }, 'G');
  await s.change({ type: 'delete', kind: 'planting', id: '4' }, 'G');
  await s.sync();
  await s.sync();
  expect(mockUpload).toHaveBeenCalledWith('gtok', [photo], 'f1');
  expect(mockApi.createTreeCheck).toHaveBeenCalledWith('gtok', 'f1', '9', expect.objectContaining({ clientId: 'ch', photos: [{ url: 'https://s/1.jpg', source: 'SUPABASE' }] }));
  expect(mockApi.createPlanting).toHaveBeenCalledWith('gtok', 'f1', { cropId: '1', sowDate: '2026-12-01', clientId: 'p' });
  expect(mockApi.updateTree).toHaveBeenCalledWith('gtok', 'f1', '9', { health: 'DEAD' }, undefined);
  expect(mockApi.deletePlanting).toHaveBeenCalledWith('gtok', 'f1', '4');
  expect(mockApi.updatePlanting).toHaveBeenCalledWith('gtok', 'f1', '3', { notes: 'x' }, undefined);
  const st = s.getState();
  expect(st.ops).toEqual([]);
  expect(st.data.sales).toEqual([]);
  expect(st.data.plantings.map((p) => p.id).sort()).toEqual(['3', '30']);
  expect(st.data.trees.find((t) => t.id === '9')).toMatchObject({ health: 'DEAD', lastCheckDate: '2026-12-01T00:00:00.000Z' });
});

test('expenses: create with the bill, edit, delete', async () => {
  const s = makeStore();
  await s.sync();
  mockUpload.mockResolvedValue([{ url: 'https://s/bill.jpg', source: 'SUPABASE' }]);
  mockApi.createExpense.mockResolvedValue(expense({ id: '40', clientId: 'e' }));
  mockApi.updateExpense.mockResolvedValue(expense({ id: '21', paid: false }));
  mockApi.deleteExpense.mockResolvedValue(undefined);
  const photo = { uri: 'file://bill.jpg', mimeType: 'image/jpeg' };
  await s.change({ type: 'create', kind: 'expense', clientId: 'e', body: { spentOn: '2026-12-01', amountInr: 90, category: 'fuel' }, photos: [photo] }, 'G');
  await s.change({ type: 'update', kind: 'expense', id: '21', body: { paid: false } }, 'G');
  await s.change({ type: 'delete', kind: 'expense', id: '40' }, 'G');
  await s.sync();
  await s.sync();
  expect(mockApi.createExpense).toHaveBeenCalledWith('gtok', 'f1', expect.objectContaining({ clientId: 'e', photos: [{ url: 'https://s/bill.jpg', source: 'SUPABASE' }] }));
  expect(mockApi.updateExpense).toHaveBeenCalledWith('gtok', 'f1', '21', { paid: false }, undefined);
  expect(mockApi.deleteExpense).toHaveBeenCalledWith('gtok', 'f1', '40');
  expect(s.getState().ops).toEqual([]);
});

test('a check without health leaves the tree health alone', async () => {
  const s = makeStore();
  await s.sync();
  mockApi.createTreeCheck.mockResolvedValue(check({ id: '12', checkDate: '2026-12-01', clientId: 'ch' }));
  await s.change({ type: 'create', kind: 'check', clientId: 'ch', parentId: '9', body: { checkDate: '2026-12-01' } }, 'G');
  await s.sync();
  await s.sync();
  expect(s.getState().data.trees[0]).toMatchObject({ health: 'HEALTHY', lastCheckDate: '2026-12-01' });
});

test('no signal: keeps everything, marks offline, tries again later', async () => {
  const s = makeStore();
  await s.load();
  mockApi.createSale.mockRejectedValue(new ApiError('No internet connection', 0));
  await s.change({ type: 'create', kind: 'sale', clientId: 's1', body: { amountInr: 1 } }, 'G');
  await s.sync();
  expect(s.getState()).toMatchObject({ online: false, lastError: 'No internet connection' });
  expect(s.waiting).toBe(1);
  expect(mockApi.records).not.toHaveBeenCalled();
  // A failed delete (not 404) also stops.
  mockApi.createSale.mockResolvedValue(sale({ id: '51', clientId: 's1' }));
  mockApi.deleteSale.mockRejectedValue(new ApiError('Server down', 503));
  await s.change({ type: 'delete', kind: 'sale', id: '5' }, 'G');
  await s.sync();
  expect(s.getState().lastError).toBe('Server down');
  expect(s.waiting).toBe(1);
});

test('odd failures count as no signal; an expired sign-in stops without marking offline', async () => {
  const s = makeStore();
  token.mockRejectedValueOnce(new Error('boom'));
  await s.sync();
  expect(s.getState()).toMatchObject({ online: false, lastError: 'Error: boom' });
  mockApi.createSale.mockRejectedValueOnce(new ApiError('Signed out', 401));
  await s.change({ type: 'create', kind: 'sale', clientId: 's1', body: {} }, 'G');
  await s.sync();
  expect(s.getState()).toMatchObject({ online: true, lastError: 'Signed out' });
  mockApi.createSale.mockRejectedValueOnce('weird');
  await s.sync();
  expect(s.getState()).toMatchObject({ online: false });
});

test('a refused change is kept with its reason; the rest still go; it can be thrown away', async () => {
  const s = makeStore();
  await s.load();
  mockApi.createTree.mockRejectedValue(new ApiError('Tag S-1 is already used', 409));
  mockApi.updateSale.mockResolvedValue(sale({ notes: 'ok' }));
  await s.change({ type: 'create', kind: 'tree', clientId: 't1', body: { tag: 'S-1' } }, 'G');
  await s.change({ type: 'create', kind: 'check', clientId: 'c1', parentId: 'local:t1', body: { checkDate: '2026-12-01' } }, 'G');
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'ok' } }, 'G');
  await s.sync();
  await s.sync();
  const st = s.getState();
  expect(st.ops.map((o) => o.key)).toEqual(['t1', 'c1']);
  expect(st.ops[0]).toMatchObject({ stuck: true, error: 'Tag S-1 is already used' });
  expect(st.errors.get('local:t1')).toBe('Tag S-1 is already used');
  expect(mockApi.createTreeCheck).not.toHaveBeenCalled();
  expect(s.waiting).toBe(1);
  await s.discard('t1');
  expect(s.getState().ops.map((o) => o.key)).toEqual(['c1']);
});

test('a non-API error from one change is treated as no signal', async () => {
  const s = makeStore();
  await s.load();
  mockApi.updateSale.mockRejectedValue(new TypeError('bad'));
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'x' } }, 'G');
  await s.sync();
  expect(s.getState().online).toBe(false);
});

describe('changes made while one is on its way', () => {
  function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  }

  test('an edit of a new record still goes, as an edit of the numbered record', async () => {
    const s = makeStore();
    await s.load();
    const d = deferred<unknown>();
    mockApi.createSale.mockReturnValueOnce(d.promise);
    mockApi.updateSale.mockResolvedValue(sale({ id: '60', amountInr: 20 }));
    await s.change({ type: 'create', kind: 'sale', clientId: 's1', body: { amountInr: 10 } }, 'G');
    const run = s.sync();
    await new Promise((r) => setTimeout(r, 0));
    await s.change({ type: 'update', kind: 'sale', id: 'local:s1', body: { amountInr: 20 } }, 'G');
    await s.change({ type: 'update', kind: 'customer', id: '7', body: { name: 'R' } }, 'G');
    d.resolve(sale({ id: '60', clientId: 's1', amountInr: 10 }));
    await run;
    expect(s.getState().ops).toEqual([
      expect.objectContaining({ type: 'update', id: '60', body: { amountInr: 20 } }),
      expect.objectContaining({ type: 'update', kind: 'customer', id: '7' }),
    ]);
    mockApi.updateCustomer.mockResolvedValue(customer({ name: 'R' }));
    await s.sync();
    expect(mockApi.updateSale).toHaveBeenCalledWith('gtok', 'f1', '60', { amountInr: 20 }, undefined);
  });

  test('an edit merged into an edit on its way stays queued; a thrown-away change is skipped', async () => {
    const s = makeStore();
    await s.load();
    const d = deferred<unknown>();
    mockApi.updateSale.mockReturnValueOnce(d.promise).mockResolvedValue(sale());
    await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'a' } }, 'G');
    await s.change({ type: 'update', kind: 'customer', id: '7', body: { name: 'b' } }, 'G');
    const run = s.sync();
    await new Promise((r) => setTimeout(r, 0));
    await s.change({ type: 'update', kind: 'sale', id: '5', body: { amountInr: 3 } }, 'G');
    const custKey = s.getState().ops.find((o) => o.kind === 'customer')?.key as string;
    await s.discard(custKey);
    d.resolve(sale());
    await run;
    expect(mockApi.updateCustomer).not.toHaveBeenCalled();
    expect(s.getState().ops).toEqual([expect.objectContaining({ id: '5', body: { notes: 'a', amountInr: 3 } })]);
  });

  test('photos added while a planting is on its way still go, and the sent ones never go twice', async () => {
    const s = makeStore();
    await s.load();
    const a = { uri: 'file://a.jpg', mimeType: 'image/jpeg' };
    const b = { uri: 'file://b.jpg', mimeType: 'image/jpeg' };
    const c = { uri: 'file://c.jpg', mimeType: 'image/jpeg' };
    const d = deferred<unknown>();
    mockUpload.mockImplementation(async (_t: string, photos: { uri: string }[]) => photos.map((p) => ({ url: `https://s/${p.uri.slice(7)}` })));
    mockApi.createPlanting.mockReturnValueOnce(d.promise);
    await s.change({ type: 'create', kind: 'planting', clientId: 'p1', body: { cropId: '1', sowDate: '2026-12-01' }, photos: [a] }, 'G');
    const run = s.sync();
    await new Promise((r) => setTimeout(r, 0));
    await s.change({ type: 'update', kind: 'planting', id: 'local:p1', body: { status: 'FINISHED' }, photos: [b] }, 'G');
    d.resolve(planting({ id: '30', clientId: 'p1' }));
    await run;
    expect(s.getState().ops).toEqual([expect.objectContaining({ type: 'update', id: '30', body: expect.objectContaining({ status: 'FINISHED' }), photos: [b] })]);

    // An edit with a photo on its way, and another photo meanwhile.
    const e = deferred<unknown>();
    mockApi.updatePlanting.mockReturnValueOnce(e.promise).mockResolvedValue(planting({ id: '30' }));
    const run2 = s.sync();
    await new Promise((r) => setTimeout(r, 0));
    await s.change({ type: 'update', kind: 'planting', id: '30', body: { stillGrowing: true }, photos: [c] }, 'G');
    e.resolve(planting({ id: '30' }));
    await run2;
    expect(mockApi.updatePlanting).toHaveBeenLastCalledWith('gtok', 'f1', '30', expect.objectContaining({ status: 'FINISHED', photos: [{ url: 'https://s/b.jpg' }] }), undefined);
    expect(s.getState().ops).toEqual([expect.objectContaining({ id: '30', photos: [c] })]);
    await s.sync();
    expect(mockApi.updatePlanting).toHaveBeenLastCalledWith('gtok', 'f1', '30', expect.objectContaining({ stillGrowing: true, photos: [{ url: 'https://s/c.jpg' }] }), undefined);
    expect(s.getState().ops).toEqual([]);
  });

  test('a check that changes on its way is just taken off', async () => {
    const s = makeStore();
    await s.load();
    const d = deferred<unknown>();
    mockApi.createTreeCheck.mockReturnValueOnce(d.promise);
    await s.change({ type: 'create', kind: 'check', clientId: 'c1', parentId: '9', body: { checkDate: '2026-12-01' } }, 'G');
    const run = s.sync();
    await new Promise((r) => setTimeout(r, 0));
    // Simulate a merged edit (checks can't be edited in the app, but stay safe).
    await s.change({ type: 'update', kind: 'tree', id: 'local:c1', body: {} } as never, 'G');
    d.resolve(check({ id: '13', clientId: 'c1' }));
    await run;
    expect(s.getState().ops).toEqual([]);
  });
});

test('one store per farm', () => {
  expect(recordsStore('a')).toBe(recordsStore('a'));
  expect(recordsStore('a')).not.toBe(recordsStore('b'));
  const first = recordsStore('a');
  resetStores();
  expect(recordsStore('a')).not.toBe(first);
  // Viewing as one person: their own copy, never mixed with the Owner's.
  const own = recordsStore('a');
  setPeekingAs('7');
  try {
    const theirs = recordsStore('a');
    expect(theirs).not.toBe(own);
    expect(theirs.farmId).toBe('a');
    expect(recordsStore('a')).toBe(theirs);
  } finally {
    setPeekingAs(null);
  }
  expect(recordsStore('a')).toBe(own);
});

test('"View as" preview: no change is made or sent, nothing waiting is dropped, reads still come', async () => {
  const s = makeStore();
  await s.sync(true);
  mockApi.updateSale.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'real' } }, 'G');
  await s.sync();
  const waiting = s.getState().ops;
  expect(waiting).toHaveLength(1);
  setPreviewing(true);
  try {
    await s.change({ type: 'update', kind: 'sale', id: '5', body: { notes: 'test' } }, 'G');
    await s.discard(waiting[0].key);
    expect(s.getState().ops).toEqual(waiting);
    mockApi.records.mockClear();
    mockApi.updateSale.mockClear();
    await s.sync(true);
    expect(mockApi.updateSale).not.toHaveBeenCalled();
    expect(mockApi.records).toHaveBeenCalled();
    expect(s.getState().ops).toEqual(waiting);
  } finally {
    setPreviewing(false);
  }
});
