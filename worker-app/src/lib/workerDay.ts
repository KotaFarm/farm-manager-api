import { totalLabourHours, round2 } from './draft';
import { formatKg, gradeLabel } from './harvest';
import type { PendingEntry } from './outbox';
import type { ActivityView, HarvestView } from './types';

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
}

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

function fromPending(p: PendingEntry): DayItem {
  const base = {
    key: `pending:${p.payload.clientId}`,
    clientId: p.payload.clientId,
    photos: p.photos.map((ph) => ph.uri),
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

function fromWork(a: ActivityView): DayItem {
  return {
    key: `work:${a.id}`,
    clientId: a.clientId ?? '',
    kind: 'work',
    date: a.activityDate.slice(0, 10),
    title: unique(a.lines.map((l) => l.activityType.name)).join(', ') || 'Note',
    details: a.lines.map((l) => `${l.activityType.name}${l.zone ? ` · ${l.zone.name}` : ''} · ${l.workerCount} × ${l.hoursEach} h`),
    amount: `${a.labourHours} h`,
    note: a.description,
    photos: a.photos.map((p) => p.url),
    state: 'sent',
  };
}

function fromHarvest(h: HarvestView): DayItem {
  const grade = gradeLabel(h.quality);
  return {
    key: `harvest:${h.id}`,
    clientId: h.clientId ?? '',
    kind: 'harvest',
    date: h.harvestDate.slice(0, 10),
    title: `${h.crop.name}${h.crop.localName ? ` · ${h.crop.localName}` : ''}`,
    details: grade ? [`Grade: ${grade}`] : [],
    amount: formatKg(h.weightKg),
    note: h.notes,
    photos: h.photos.map((p) => p.url),
    state: 'sent',
  };
}

/** Sort the worker's entries into today and earlier, and add up today's hours and kg. */
export function workerDay(args: { pending: PendingEntry[]; work: ActivityView[]; harvests: HarvestView[]; today: string }): WorkerDay {
  const sent = [...args.work.map(fromWork), ...args.harvests.map(fromHarvest)];
  // An entry the server already has (its answer got lost) shows once, as sent.
  const onServer = new Set(sent.map((s) => s.clientId).filter(Boolean));
  const waiting = args.pending.map(fromPending).filter((p) => !onServer.has(p.clientId));
  const byDateDesc = (a: DayItem, b: DayItem) => b.date.localeCompare(a.date);

  const sentToday = sent.filter((s) => s.date === args.today);
  const earlier = sent.filter((s) => s.date !== args.today).sort(byDateDesc);

  let hours = args.work.filter((a) => a.activityDate.slice(0, 10) === args.today).reduce((n, a) => n + a.labourHours, 0);
  let kg = args.harvests.filter((h) => h.harvestDate.slice(0, 10) === args.today).reduce((n, h) => n + h.weightKg, 0);
  for (const p of args.pending) {
    if (onServer.has(p.payload.clientId) || p.stuck) continue;
    if (p.kind === 'harvest') {
      if (p.payload.harvestDate === args.today) kg += p.payload.weightKg;
    } else if (p.payload.activityDate === args.today) {
      hours += totalLabourHours(p.payload.lines);
    }
  }
  return { today: [...waiting, ...sentToday], earlier, hours: round2(hours), kg: round2(kg) };
}
