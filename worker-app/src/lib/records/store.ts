import { ApiError, api } from '../api';
import { photosSaved, uploadPhotos } from '../outbox';
import { sendOriginals } from '../driveOriginals';
import { load, save } from '../storage';
import type { RecordsSnapshot, TreeCheckView } from '../types';
import {
  EMPTY,
  applyOps,
  coalesce,
  localId,
  mergeChanges,
  remap,
  removeRow,
  touchTree,
  upsert,
  versionOf,
  waitsForParent,
  type Change,
  type Collections,
  type CreateOp,
  type Op,
  type Shown,
  type UpdateOp,
} from './ops';
import { peekingAs, previewing } from '../preview';
import { trackAction } from '../usage';

/** App-use verbs for record changes (`save:sale`, `edit:tree`, `delete:planting`…). */
const VERB = { create: 'save', update: 'edit', delete: 'delete' } as const;

/** Where each farm's copy lives on the phone. */
export const recordsKey = (farmId: string) => `farmwork.records.${farmId}`;

/** Fetch a fresh copy at most this often (ms) unless asked. */
export const STALE_MS = 60_000;

/**
 * Between fetches the phone asks only for what changed since its copy.
 * At least this often (ms) it takes the whole copy again instead, which
 * also picks up the rare change the server can't list (an AppSheet edit
 * to an old tree check).
 */
export const FULL_COPY_MS = 24 * 60 * 60 * 1000;

interface Saved {
  base: Collections;
  ops: Op[];
  /** When the copy last came from the server (ISO), or null. */
  syncedAt: string | null;
  /** When the last whole copy came (ISO), or null. */
  fullAt?: string | null;
}

export interface RecordsState extends Shown {
  /** False until the phone's copy has been read. */
  ready: boolean;
  ops: Op[];
  syncedAt: string | null;
  syncing: boolean;
  /** Why the last send or fetch failed (null when it worked). */
  lastError: string | null;
  /** False after a failed attempt because of no signal / server trouble. */
  online: boolean;
  /** Finished send attempts (so screens can schedule the next try). */
  runs: number;
}

export type TokenFn = () => Promise<string>;

let counter = 0;
function newKey(): string {
  counter += 1;
  return `op-${Date.now().toString(36)}-${counter}`;
}

/**
 * One farm's records on this phone: saved copy + waiting changes, sent in
 * order when there's signal. Screens subscribe and redraw on every change.
 */
export class RecordsStore {
  private saved: Saved = { base: EMPTY, ops: [], syncedAt: null };
  private ready = false;
  private syncing = false;
  private lastError: string | null = null;
  private online = true;
  private runs = 0;
  private loading: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private state: RecordsState;
  private token: TokenFn | null = null;
  /** An edit was refused because the record changed: fetch the latest on the next run. */
  private refetch = false;

  constructor(readonly farmId: string) {
    this.state = this.compute();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): RecordsState => this.state;

  /** How the store gets a fresh sign-in token when it sends. */
  setToken(token: TokenFn) {
    this.token = token;
  }

  /** Read the phone's copy (once). */
  load(): Promise<void> {
    this.loading ??= (async () => {
      const saved = await load<Saved>(recordsKey(this.farmId));
      if (saved) {
        this.saved = { base: { ...EMPTY, ...saved.base }, ops: saved.ops ?? [], syncedAt: saved.syncedAt ?? null, fullAt: saved.fullAt ?? null };
      }
      this.ready = true;
      this.emit();
    })();
    return this.loading;
  }

  /** Make a change: shown at once, saved on the phone, sent when possible. */
  async change(change: Change, by: string | null): Promise<void> {
    // "View as" preview: nothing is saved (the strip on every screen says so).
    if (previewing()) return;
    await this.load();
    // An edit builds on the version the phone has: the server refuses it if someone changed the record since.
    const version = change.type === 'update' ? versionOf(this.saved.base, change.kind, change.id) : undefined;
    const op = {
      ...change,
      ...(version === undefined ? {} : { version }),
      key: change.type === 'create' ? change.clientId : newKey(),
      at: new Date().toISOString(),
      by,
    } as Op;
    this.saved = { ...this.saved, ops: coalesce(this.saved.ops, op) };
    this.emit();
    trackAction(`${VERB[change.type]}:${change.kind}`);
    await this.persist();
    void this.sync();
  }

  /** Throw away a change the server refused. */
  async discard(key: string): Promise<void> {
    if (previewing()) return; // a preview never drops what waits on this phone
    this.saved = { ...this.saved, ops: this.saved.ops.filter((o) => o.key !== key) };
    this.emit();
    await this.persist();
  }

  /** True when the copy is older than STALE_MS (or there's none). */
  isStale(now = Date.now()): boolean {
    return !this.saved.syncedAt || now - Date.parse(this.saved.syncedAt) > STALE_MS;
  }

  /**
   * Send waiting changes, then (when `pull`, or the copy is stale) fetch a
   * fresh copy. Calls made while a run is going share it.
   */
  sync(pull = false): Promise<void> {
    if (!this.running) {
      this.running = this.run(pull).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  /** Changes that will be sent automatically (not refused ones). */
  get waiting(): number {
    return this.saved.ops.filter((o) => !o.stuck).length;
  }

  private async run(pull: boolean) {
    if (!this.token) return;
    await this.load();
    this.syncing = true;
    this.emit();
    try {
      const token = await this.token();
      const allSent = await this.push(token);
      void sendOriginals(token); // full-size photos to Google Drive, in the background (push throws when it stops)
      if (allSent && (pull || this.refetch || this.isStale())) await this.pull(token);
      this.lastError = null;
      this.online = true;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
      this.lastError = err.message;
      this.online = !err.retryable;
    }
    this.syncing = false;
    this.runs += 1;
    this.emit();
    await this.persist();
  }

  /**
   * Fetch what changed since the copy (or the whole copy when there is
   * none, it is a day old, or the server sends it whole anyway).
   */
  private async pull(token: string) {
    const { syncedAt, fullAt } = this.saved;
    const whole = !syncedAt || !fullAt || Date.now() - Date.parse(fullAt) > FULL_COPY_MS;
    const fresh = await api.records(token, this.farmId, whole ? undefined : syncedAt);
    const delta = fresh.full === false;
    const base = delta
      ? mergeChanges(this.saved.base, fromSnapshot(fresh), fresh.deleted ?? { sales: [], plantings: [] })
      : fromSnapshot(fresh);
    this.saved = { ...this.saved, base, syncedAt: fresh.at, fullAt: delta ? fullAt : fresh.at };
    this.refetch = false;
  }

  /** Send changes oldest first. False if it had to stop (no signal). */
  private async push(token: string): Promise<boolean> {
    // "View as" preview: what waits stays for the Owner's own view; reads still come.
    if (previewing()) return true;
    for (const op of [...this.saved.ops]) {
      const current = this.saved.ops.find((o) => o.key === op.key);
      // Edited away while we were sending, refused before, or waiting on a parent.
      if (!current || current.stuck || waitsForParent(current)) continue;
      try {
        await this.send(token, current);
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
        if (err.keepQueued) throw err;
        if (err.status === 409) this.refetch = true;
        this.saved = {
          ...this.saved,
          ops: this.saved.ops.map((o) => (o.key === current.key ? { ...o, error: err.message, stuck: true } : o)),
        };
        this.emit();
        continue;
      }
      await this.persist();
    }
    return true;
  }

  /** Send one change and fold the server's answer into the copy. */
  private async send(token: string, op: Op) {
    const f = this.farmId;
    // Ask the server first; read the queue afterwards (it may have changed meanwhile).
    let fold: (base: Collections, ops: Op[]) => [Collections, Op[]];
    if (op.type === 'create') {
      const photos = op.photos?.length ? await uploadPhotos(token, op.photos, f) : [];
      const body = { ...op.body, clientId: op.clientId, ...(photos.length ? { photos } : {}) };
      const row = await createCall(token, f, op, body);
      await photosSaved(op.photos ?? [], f);
      fold = (base, ops) => {
        let b = upsert(base, op.kind, row);
        if (op.kind === 'check') b = { ...b, trees: touchTree(b.trees, op.parentId as string, (row as TreeCheckView).checkDate, op.body.health) };
        return [b, remap(ops, localId(op.clientId), row.id)];
      };
    } else if (op.type === 'update') {
      const photos = op.photos?.length ? await uploadPhotos(token, op.photos, f) : [];
      const row = await updateCall(token, f, op.kind, op.id, photos.length ? { ...op.body, photos } : op.body, op.version);
      await photosSaved(op.photos ?? [], f);
      fold = (base, ops) => [upsert(base, op.kind, row), ops];
    } else {
      await deleteCall(token, f, op.kind, op.id).catch((e: unknown) => {
        // Someone already deleted it: that's what we wanted.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      });
      fold = (base, ops) => [removeRow(base, op.kind, op.id), ops];
    }
    const [base, ops] = fold(this.saved.base, settle(this.saved.ops, op));
    this.saved = { ...this.saved, base, ops };
    this.emit();
  }

  private compute(): RecordsState {
    return {
      ...applyOps(this.saved.base, this.saved.ops),
      ready: this.ready,
      ops: this.saved.ops,
      syncedAt: this.saved.syncedAt,
      syncing: this.syncing,
      lastError: this.lastError,
      online: this.online,
      runs: this.runs,
    };
  }

  private emit() {
    this.state = this.compute();
    for (const l of this.listeners) l();
  }

  private persist() {
    return save(recordsKey(this.farmId), this.saved);
  }
}

/**
 * Take a sent change off the queue. If it was edited while on its way, the
 * edit still has to go: a create becomes an update of the new record.
 */
function settle(ops: Op[], sent: Op): Op[] {
  const latest = ops.find((o) => o.key === sent.key);
  if (!latest || latest === sent) return ops.filter((o) => o.key !== sent.key);
  // Photos added while it was on its way still go; the ones sent don't go twice.
  const edited = latest as CreateOp | UpdateOp;
  const left = (edited.photos ?? []).slice((sent as CreateOp | UpdateOp).photos?.length ?? 0);
  const photos = left.length ? { photos: left } : {};
  const at = ops.indexOf(latest);
  if (edited.type === 'update') return [...ops.slice(0, at), { ...edited, photos: undefined, ...photos }, ...ops.slice(at + 1)];
  if (edited.kind === 'check') return ops.filter((o) => o.key !== sent.key);
  const update: Op = { type: 'update', kind: edited.kind, id: localId(edited.clientId), body: edited.body, key: newKey(), at: edited.at, by: edited.by, ...photos };
  return ops.map((o) => (o.key === sent.key ? update : o));
}

function fromSnapshot(s: RecordsSnapshot): Collections {
  const { at: _at, full: _full, deleted: _deleted, ...rest } = s;
  return { ...EMPTY, ...rest };
}

type Row = { id: string; clientId?: string | null };

function createCall(token: string, f: string, op: CreateOp, body: Record<string, unknown>): Promise<Row> {
  switch (op.kind) {
    case 'sale':
      return api.createSale(token, f, body);
    case 'customer':
      return api.createCustomer(token, f, body);
    case 'planting':
      return api.createPlanting(token, f, body);
    case 'tree':
      return api.createTree(token, f, body);
    case 'check':
      return api.createTreeCheck(token, f, op.parentId as string, body);
    case 'expense':
      return api.createExpense(token, f, body);
  }
}

function updateCall(
  token: string,
  f: string,
  kind: 'sale' | 'customer' | 'planting' | 'tree' | 'expense',
  id: string,
  body: Record<string, unknown>,
  version?: number,
): Promise<Row> {
  switch (kind) {
    case 'sale':
      return api.updateSale(token, f, id, body, version);
    case 'customer':
      return api.updateCustomer(token, f, id, body, version);
    case 'planting':
      return api.updatePlanting(token, f, id, body, version);
    case 'tree':
      return api.updateTree(token, f, id, body, version);
    case 'expense':
      return api.updateExpense(token, f, id, body, version);
  }
}

function deleteCall(token: string, f: string, kind: 'sale' | 'planting' | 'expense', id: string) {
  if (kind === 'expense') return api.deleteExpense(token, f, id);
  return kind === 'sale' ? api.deleteSale(token, f, id) : api.deletePlanting(token, f, id);
}

const stores = new Map<string, RecordsStore>();

/**
 * The one store for a farm (shared by every screen). While the Owner views
 * the app as one person, a separate store holds that person's copy, so it
 * never mixes with the Owner's.
 */
export function recordsStore(farmId: string): RecordsStore {
  const peek = peekingAs();
  const key = peek ? `${farmId}|peek:${peek}` : farmId;
  let s = stores.get(key);
  if (!s) {
    s = new RecordsStore(farmId);
    stores.set(key, s);
  }
  return s;
}

/** Tests only: forget every store. */
export function resetStores() {
  stores.clear();
}
