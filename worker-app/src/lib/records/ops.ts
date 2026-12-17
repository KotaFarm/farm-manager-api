import type { PendingPhoto } from '../outbox';
import type {
  Crop,
  CustomerView,
  ExpenseView,
  PlantingView,
  SaleView,
  TreeCheckView,
  TreeView,
  Zone,
} from '../types';

/**
 * The owner's records on the phone: the last copy from the server (`base`)
 * plus the changes made since (`ops`, oldest first). What the screens show
 * is the base with the changes applied, so every edit shows at once, with
 * or without signal. Pure functions only: no storage, no network.
 */

export type Kind = 'sale' | 'customer' | 'planting' | 'tree' | 'check' | 'expense';
export type Body = Record<string, unknown>;

export interface Collections {
  sales: SaleView[];
  customers: CustomerView[];
  plantings: PlantingView[];
  trees: TreeView[];
  checks: TreeCheckView[];
  crops: Crop[];
  zones: Zone[];
  /** Owners and Managers only. */
  expenses: ExpenseView[];
}

export const EMPTY: Collections = { sales: [], customers: [], plantings: [], trees: [], checks: [], crops: [], zones: [], expenses: [] };

interface OpBase {
  /** Unique per change (the clientId for creates). */
  key: string;
  /** When it was made on the phone (ISO). */
  at: string;
  /** Who made it, shown as "added by" / "edited by" until the server answers. */
  by: string | null;
  /** Why the server refused it. */
  error?: string;
  /** The server refused it: sending again won't help until it's edited. */
  stuck?: boolean;
}

export interface CreateOp extends OpBase {
  type: 'create';
  kind: Kind;
  clientId: string;
  body: Body;
  photos?: PendingPhoto[];
  /** The tree a check belongs to. */
  parentId?: string;
}

export interface UpdateOp extends OpBase {
  type: 'update';
  kind: Exclude<Kind, 'check'>;
  id: string;
  body: Body;
  /** The record's version when the edit was made: sent as If-Match, so an edit over someone else's change is refused. */
  version?: number;
  /** Photos added with the change (plantings: a photo with each status change). */
  photos?: PendingPhoto[];
}

export interface DeleteOp extends OpBase {
  type: 'delete';
  kind: 'sale' | 'planting' | 'expense';
  id: string;
}

export type Op = CreateOp | UpdateOp | DeleteOp;

/** A change as the screens hand it over (the store adds key, time and author). */
export type Change =
  | Omit<CreateOp, keyof OpBase>
  | Omit<UpdateOp, keyof OpBase>
  | Omit<DeleteOp, keyof OpBase>;

const LOCAL = 'local:';

/** The id a record has on the phone before the server has numbered it. */
export function localId(clientId: string): string {
  return `${LOCAL}${clientId}`;
}

export function isLocal(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(LOCAL);
}

const LIST: Record<Kind, 'sales' | 'customers' | 'plantings' | 'trees' | 'checks' | 'expenses'> = {
  expense: 'expenses',
  sale: 'sales',
  customer: 'customers',
  planting: 'plantings',
  tree: 'trees',
  check: 'checks',
};

/** Fields that point at another record. */
const REF_KEYS = ['customerId', 'treeId'] as const;

/**
 * Add a change to the queue, folding it into earlier ones where possible,
 * so a slow connection sends as little as it can:
 * - editing a record that isn't sent yet just changes what will be sent;
 * - two edits of the same record become one;
 * - deleting a record that isn't sent yet drops it altogether.
 */
export function coalesce(ops: Op[], op: Op): Op[] {
  if (op.type === 'create') return [...ops, op];
  const created = isLocal(op.id) ? ops.find((o) => o.type === 'create' && localId(o.clientId) === op.id) : undefined;

  if (op.type === 'update') {
    const target =
      created ?? ops.find((o) => o.type === 'update' && o.kind === op.kind && o.id === op.id);
    if (!target) return [...ops, op];
    // Fixing a refused edit: it now builds on the copy the phone has since fetched.
    const version = target.stuck && target.type === 'update' ? { version: op.version } : {};
    return ops.map((o) =>
      o === target ? ({ ...o, body: { ...(o as CreateOp | UpdateOp).body, ...op.body }, ...photosOf(o as CreateOp | UpdateOp, op), ...version, error: undefined, stuck: false } as Op) : o,
    );
  }

  // Delete: earlier edits of it no longer matter.
  const rest = ops.filter((o) => o !== created && !(o.type === 'update' && o.id === op.id));
  return created ? rest : [...rest, op];
}

/** An edit's photos join those of the change it folds into. */
function photosOf(into: CreateOp | UpdateOp, op: UpdateOp): { photos?: PendingPhoto[] } {
  return op.photos?.length ? { photos: [...(into.photos ?? []), ...op.photos] } : {};
}

/** After the server numbers a new record, point later changes at its real id. */
export function remap(ops: Op[], from: string, to: string): Op[] {
  return ops.map((o) => {
    const next = { ...o } as Op;
    if ('id' in next && next.id === from) next.id = to;
    if (next.type === 'create' && next.parentId === from) next.parentId = to;
    if ('body' in next && REF_KEYS.some((k) => next.body[k] === from)) {
      next.body = { ...next.body };
      for (const k of REF_KEYS) if (next.body[k] === from) next.body[k] = to;
    }
    return next;
  });
}

/** True while a change still points at a record the server hasn't numbered. */
export function waitsForParent(op: Op): boolean {
  if (op.type === 'create') return isLocal(op.parentId) || REF_KEYS.some((k) => isLocal(op.body[k] as string));
  if (isLocal(op.id)) return true;
  return op.type === 'update' && REF_KEYS.some((k) => isLocal(op.body[k] as string));
}

// ── Showing the changes ──

function cropRef(d: Collections, id: unknown) {
  const c = d.crops.find((x) => x.id === id);
  return { id: String(id), name: c?.name ?? '—', localName: c?.localName ?? null };
}

function zoneRef(d: Collections, id: unknown) {
  return { id: String(id), name: d.zones.find((x) => x.id === id)?.name ?? '—' };
}

function customerRef(d: Collections, id: unknown) {
  return { id: String(id), name: d.customers.find((x) => x.id === id)?.name ?? '—' };
}

/** Photos waiting with an edit, shown after the record's own. */
function addedPhotos(row: object, photos: PendingPhoto[] | undefined): { photos?: unknown[] } {
  if (!photos?.length) return {};
  const had = (row as { photos?: unknown[] }).photos ?? [];
  return { photos: [...had, ...photos.map((p) => ({ url: p.uploadedUrl ?? p.uri, caption: p.caption ?? null }))] };
}

/** Copy the sent fields onto a record, turning ids into the names it shows. */
function patch<T extends object>(row: T, body: Body, d: Collections): T {
  const out = { ...row } as Record<string, unknown>;
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined) continue;
    if (k === 'cropId') out.crop = v === null ? null : cropRef(d, v);
    else if (k === 'zoneId') out.zone = v === null ? null : zoneRef(d, v);
    else if (k === 'customerId') out.customer = v === null ? null : customerRef(d, v);
    else out[k] = v === '' ? null : v;
  }
  return out as T;
}

function template(op: CreateOp): Record<string, unknown> {
  const audit = { id: localId(op.clientId), clientId: op.clientId, createdAt: op.at, updatedAt: op.at, enteredByLabel: op.by, editedByLabel: null };
  const photos = (op.photos ?? []).map((p) => ({ url: p.uploadedUrl ?? p.uri, caption: p.caption ?? null }));
  switch (op.kind) {
    case 'sale':
      return { ...audit, crop: null, quantityKg: null, customer: null, notes: null };
    case 'customer':
      return { ...audit, phone: null, location: null, active: true };
    case 'planting':
      return { ...audit, zone: null, method: null, status: null, seedKg: null, saplings: null, notes: null, photos };
    case 'tree':
      return { ...audit, zone: null, taggedDate: null, health: null, notes: null, lastCheckDate: null };
    case 'check':
      return { ...audit, treeId: op.parentId, notes: null, photos, enteredByLabel: op.by ?? 'You' };
    case 'expense':
      return { ...audit, notes: null, paid: true, photos, fromSheet: false };
  }
}

/** Newest first / A–Z, as each list is shown. */
export function sortAll(d: Collections): Collections {
  const byDate = <T,>(get: (x: T) => string) => (a: T, b: T) => get(b).slice(0, 10).localeCompare(get(a).slice(0, 10));
  return {
    ...d,
    sales: [...d.sales].sort((a, b) => byDate<SaleView>((x) => x.saleDate)(a, b) || b.createdAt.localeCompare(a.createdAt)),
    plantings: [...d.plantings].sort((a, b) => byDate<PlantingView>((x) => x.sowDate)(a, b) || b.createdAt.localeCompare(a.createdAt)),
    checks: [...d.checks].sort((a, b) => byDate<TreeCheckView>((x) => x.checkDate)(a, b) || b.createdAt.localeCompare(a.createdAt)),
    trees: [...d.trees].sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true })),
    customers: [...d.customers].sort((a, b) => a.name.localeCompare(b.name)),
    expenses: [...d.expenses].sort((a, b) => byDate<ExpenseView>((x) => x.spentOn)(a, b) || b.createdAt.localeCompare(a.createdAt)),
  };
}

/** A check also moves its tree's last check date and, if given, its health. */
export function touchTree(trees: TreeView[], treeId: string, checkDate: string, health?: unknown): TreeView[] {
  return trees.map((t) =>
    t.id !== treeId
      ? t
      : {
          ...t,
          lastCheckDate: (t.lastCheckDate ?? '') > checkDate ? t.lastCheckDate : checkDate,
          health: (health as TreeView['health']) ?? t.health,
        },
  );
}

/** Put a record the server sent into the copy (replacing the phone's version). */
export function upsert(d: Collections, kind: Kind, row: { id: string; clientId?: string | null }): Collections {
  const list = d[LIST[kind]] as { id: string; clientId?: string | null }[];
  const rest = list.filter((r) => r.id !== row.id && !(row.clientId && r.clientId === row.clientId));
  return { ...d, [LIST[kind]]: [row, ...rest] };
}

/** The record's version in the copy (what an edit of it builds on). */
export function versionOf(d: Collections, kind: Kind, id: string): number | undefined {
  return (d[LIST[kind]] as { id: string; version?: number }[]).find((r) => r.id === id)?.version;
}

type Changed = Pick<Collections, 'sales' | 'customers' | 'plantings' | 'trees' | 'checks' | 'expenses'>;

/**
 * Fold "what changed since" into the copy: changed rows replace theirs by
 * id, new ones are added, deleted ones go; crops and fields come whole.
 */
export function mergeChanges(d: Collections, changed: Changed & Pick<Collections, 'crops' | 'zones'>, deleted: { sales: string[]; plantings: string[]; expenses?: string[] }): Collections {
  const merge = <T extends { id: string }>(old: T[], fresh: T[], gone: string[] = []) => {
    const drop = new Set([...fresh.map((r) => r.id), ...gone]);
    return [...fresh, ...old.filter((r) => !drop.has(r.id))];
  };
  return {
    sales: merge(d.sales, changed.sales, deleted.sales),
    customers: merge(d.customers, changed.customers),
    plantings: merge(d.plantings, changed.plantings, deleted.plantings),
    trees: merge(d.trees, changed.trees),
    checks: merge(d.checks, changed.checks),
    crops: changed.crops,
    zones: changed.zones,
    expenses: merge(d.expenses, changed.expenses, deleted.expenses),
  };
}

export function removeRow(d: Collections, kind: Kind, id: string): Collections {
  const list = d[LIST[kind]] as { id: string }[];
  return { ...d, [LIST[kind]]: list.filter((r) => r.id !== id) };
}

export interface Shown {
  data: Collections;
  /** Records with changes not yet on the server. */
  pending: Set<string>;
  /** Records the server refused a change to, and why. */
  errors: Map<string, string>;
}

/** The base copy with every waiting change applied: what the screens show. */
export function applyOps(base: Collections, ops: Op[]): Shown {
  let d = base;
  const pending = new Set<string>();
  const errors = new Map<string, string>();
  for (const op of ops) {
    const listName = LIST[op.kind];
    const list = d[listName] as { id: string; clientId?: string | null }[];
    let id: string;
    if (op.type === 'create') {
      id = localId(op.clientId);
      // Already on the server (the answer was lost): show the server's copy.
      const sent = list.find((r) => r.clientId === op.clientId);
      if (sent) id = sent.id;
      else {
        d = { ...d, [listName]: [...list, patch(template(op), op.body, d)] };
        if (op.kind === 'check') d = { ...d, trees: touchTree(d.trees, op.parentId as string, op.body.checkDate as string, op.body.health) };
      }
    } else {
      id = op.id;
      if (op.type === 'delete') d = removeRow(d, op.kind, op.id);
      else
        d = {
          ...d,
          [listName]: list.map((r) => (r.id === op.id ? { ...patch(r, op.body, d), ...addedPhotos(r, op.photos), editedByLabel: op.by, updatedAt: op.at } : r)),
        };
    }
    pending.add(id);
    if (op.error) errors.set(id, op.error);
  }
  return { data: sortAll(d), pending, errors };
}
