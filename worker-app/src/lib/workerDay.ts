import { totalLabourHours, round2 } from './draft';
import { GRADES, formatKg } from './harvest';
import { getLang } from './lang';
import { isChange, type PendingChange, type PendingCreate, type PendingEntry, type PendingPhoto } from './outbox';
import type { ActivityView, Grade, HarvestView } from './types';

/** One entry on the worker's home screen, sent or still on the phone. */
export interface DayItem {
  key: string;
  kind: 'work' | 'harvest';
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  /** "Weeding · Okra Field · 2 × 3 h", "Grade: High". */
  details: string[];
  /** "6 h", "2.5 kg". */
  amount: string;
  note: string | null;
  photos: string[];
  /** sent: on the server. waiting: on this phone until there's signal. refused: the server said no. */
  state: 'sent' | 'waiting' | 'refused';
  error?: string;
  clientId: string;
  /** Server id, for entries already sent. */
  id?: string;
  /** The worker may still fix or delete it (sent less than 24 hours ago). */
  fixable: boolean;
  /** A harvest's current kg, grade and note, to fill the fix form. */
  harvest?: { weightKg: number; quality: Grade | null; notes: string | null };
  /** A fix or delete of this entry is waiting to be sent. */
  changing?: boolean;
  /** Still on the phone: its photos, so the card can show each one's upload state (components/UploadStatus.tsx). */
  uploads?: PendingPhoto[];
  /** Still on the phone and its last send found no signal. */
  offline?: boolean;
}

/** How long after saving a worker may fix their own entry (the API allows the same). */
export const FIX_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface WorkerDay {
  /** Waiting entries (any day) first, then what was sent today. */
  today: DayItem[];
  /** Sent before today, newest first. */
  earlier: DayItem[];
  /** Labour hours today, sent and waiting. */
  hours: number;
  /** Kg harvested today, sent and waiting. */
  kg: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const unique = (names: string[]) => [...new Set(names)];

function fromPending(p: PendingCreate): DayItem {
  const base = {
    key: `pending:${p.payload.clientId}`,
    clientId: p.payload.clientId,
    fixable: false,
    photos: p.photos.map((ph) => ph.uri),
    uploads: p.photos,
    offline: !!p.lastError && !p.stuck,
    state: p.stuck ? ('refused' as const) : ('waiting' as const),
    ...(p.stuck ? { error: p.lastError } : {}),
  };
  if (p.kind === 'harvest') {
    return {
      ...base,
      kind: 'harvest',
      date: p.payload.harvestDate,
      title: p.label,
      details: [],
      amount: formatKg(p.payload.weightKg),
      note: p.payload.notes ?? null,
    };
  }
  const lines = p.payload.lines;
  return {
    ...base,
    kind: 'work',
    date: p.payload.activityDate,
    title: p.label ?? (lines.length ? plural(lines.length, 'line', 'lines') : 'Note'),
    details: [],
    amount: `${totalLabourHours(lines)} h`,
    note: p.payload.description ?? null,
  };
}

/** Hindi when the phone is set to Hindi only and there is a Hindi name; English otherwise (titles stay short in "Both"). */
const say = (en: string, hi?: string | null): string => (getLang() === 'hi' && hi ? hi : en);

const recent = (createdAt: string | undefined, now: number) => !!createdAt && now - new Date(createdAt).getTime() <= FIX_WINDOW_MS;

function fromWork(a: ActivityView, now: number): DayItem {
  return {
    key: `work:${a.id}`,
    id: a.id,
    fixable: recent(a.createdAt, now),
    clientId: a.clientId ?? '',
    kind: 'work',
    date: a.activityDate.slice(0, 10),
    title: unique(a.lines.map((l) => say(l.activityType.name, l.activityType.localName))).join(', ') || (a.photos.length ? say('Photo update', 'फोटो भेजें') : say('Note', 'टिप्पणी')),
    details: a.lines.map((l) => `${say(l.activityType.name, l.activityType.localName)}${l.zone ? ` · ${l.zone.name}` : ''} · ${l.workerCount} × ${l.hoursEach} h`),
    amount: `${a.labourHours} h`,
    note: a.description,
    photos: a.photos.map((p) => p.url),
    state: 'sent',
  };
}

function fromHarvest(h: HarvestView, now: number): DayItem {
  const grade = GRADES.find((g) => g.value === h.quality);
  return {
    key: `harvest:${h.id}`,
    id: h.id,
    fixable: recent(h.createdAt, now),
    harvest: { weightKg: h.weightKg, quality: h.quality, notes: h.notes },
    clientId: h.clientId ?? '',
    kind: 'harvest',
    date: h.harvestDate.slice(0, 10),
    title: `${h.crop.name}${h.crop.localName ? ` · ${h.crop.localName}` : ''}`,
    details: grade ? [say(`Grade: ${grade.en}`, `गुणवत्ता: ${grade.hi}`)] : [],
    amount: formatKg(h.weightKg),
    note: h.notes,
    photos: h.photos.map((p) => p.url),
    state: 'sent',
  };
}

/** A fix the server refused: shown so the worker can remove it. */
function fromRefusedChange(c: PendingChange): DayItem {
  return {
    key: `pending:${c.payload.clientId}`,
    clientId: c.payload.clientId,
    fixable: false,
    kind: c.kind === 'delete-work' ? 'work' : 'harvest',
    date: c.queuedAt.slice(0, 10),
    title: c.kind === 'fix-harvest' ? 'Harvest fix' : 'Delete',
    details: [],
    amount: '',
    note: null,
    photos: [],
    state: 'refused',
    error: c.lastError,
  };
}

/** Sort the worker's entries into today and earlier, and add up today's hours and kg. */
export function workerDay(args: { pending: PendingEntry[]; work: ActivityView[]; harvests: HarvestView[]; today: string; now?: number }): WorkerDay {
  const now = args.now ?? Date.now();
  const creates = args.pending.filter((p): p is PendingCreate => !isChange(p) && p.kind !== 'task-done');
  const changes = args.pending.filter(isChange);
  const live = changes.filter((c) => !c.stuck);
  const deleted = new Set(live.filter((c) => c.kind !== 'fix-harvest').map((c) => `${c.kind === 'delete-work' ? 'work' : 'harvest'}:${c.id}`));
  const fixes = new Map(live.filter((c) => c.kind === 'fix-harvest').map((c) => [c.id, c.payload]));

  // Waiting fixes show at once: deleted entries drop out, fixed harvests show the new numbers.
  const work = args.work.filter((a) => !deleted.has(`work:${a.id}`));
  const harvests = args.harvests
    .filter((h) => !deleted.has(`harvest:${h.id}`))
    .map((h) => {
      const fix = fixes.get(h.id);
      if (!fix) return { view: h, changing: false };
      return {
        view: {
          ...h,
          weightKg: fix.weightKg ?? h.weightKg,
          quality: fix.quality === undefined ? h.quality : fix.quality,
          notes: fix.notes === undefined ? h.notes : fix.notes,
        },
        changing: true,
      };
    });

  const sent = [
    ...work.map((a) => fromWork(a, now)),
    ...harvests.map(({ view, changing }) => ({ ...fromHarvest(view, now), ...(changing ? { changing, state: 'waiting' as const } : {}) })),
  ];
  // An entry the server already has (its answer got lost) shows once, as sent.
  const onServer = new Set([...args.work, ...args.harvests].map((s) => s.clientId).filter(Boolean));
  const waiting = [
    ...creates.map(fromPending).filter((p) => !onServer.has(p.clientId)),
    ...changes.filter((c) => c.stuck).map(fromRefusedChange),
  ];
  const byDateDesc = (a: DayItem, b: DayItem) => b.date.localeCompare(a.date);

  const sentToday = sent.filter((s) => s.date === args.today);
  const earlier = sent.filter((s) => s.date !== args.today).sort(byDateDesc);

  let hours = work.filter((a) => a.activityDate.slice(0, 10) === args.today).reduce((n, a) => n + a.labourHours, 0);
  let kg = harvests.filter(({ view }) => view.harvestDate.slice(0, 10) === args.today).reduce((n, { view }) => n + view.weightKg, 0);
  for (const p of creates) {
    if (onServer.has(p.payload.clientId) || p.stuck) continue;
    if (p.kind === 'harvest') {
      if (p.payload.harvestDate === args.today) kg += p.payload.weightKg;
    } else if (p.payload.activityDate === args.today) {
      hours += totalLabourHours(p.payload.lines);
    }
  }
  return { today: [...waiting, ...sentToday], earlier, hours: round2(hours), kg: round2(kg) };
}
