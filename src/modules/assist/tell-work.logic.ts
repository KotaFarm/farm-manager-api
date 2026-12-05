import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';

/*
 * Pure pieces of "Tell the app" on the work form: a manager speaks (the
 * phone keyboard's mic) or types what was done, in Hindi, English or both,
 * and Claude fills in the work form. No I/O here.
 */

/** Something Claude may pick from: a work type, a field or a worker. */
export interface Choice {
  id: string;
  name: string;
  localName?: string | null;
}

export interface WorkChoices {
  types: Choice[];
  zones: Choice[];
  workers: Choice[];
}

export interface WorkLineRead {
  activityTypeId: string;
  zoneId: string | null;
  workerCount: number;
  hoursEach: number;
}

/** What the form gets back. Anything not said, or not sure, is null (lines: left out). */
export interface WorkRead {
  /** The day the work was done (YYYY-MM-DD), within the last `MAX_DAYS_BACK` days. */
  date: string | null;
  /** The registered worker who did it all, alone. */
  workerId: string | null;
  /** Someone named who isn't a registered worker (a temp hire). */
  otherWorker: string | null;
  lines: WorkLineRead[];
  note: string | null;
}

/** Most text taken (about a minute of speech). */
export const MAX_TELL_CHARS = 1_000;
/** Same limits as the form's steppers. */
export const MAX_WORKERS = 50;
export const MIN_HOURS = 0.5;
export const MAX_HOURS = 12;
export const MAX_LINES = 10;
const MAX_DAYS_BACK = 30;
const MAX_NOTE = 500;
const MAX_OTHER = 60;
const DAY = 86_400_000;

/** Answer length: a handful of lines and a note. */
const MAX_TOKENS = 600;

/** Reserved before the call: instructions, ~100 choices and the text, rounded up. */
export function tellWorkEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 3_000, output_tokens: MAX_TOKENS }, false);
}

const SYSTEM = [
  'A farm manager in India says what work was done on the farm, often by phone voice typing in Hindi, English or both (speech-to-text mistakes are common). Fill in the work form.',
  'lines: one per work type and field. activityTypeId from the work types list; zoneId from the fields list or null; workerCount = how many people (default 1); hoursEach = hours each person worked (default null if not said).',
  'date: the day the work was done, YYYY-MM-DD, from words like आज/today, कल/yesterday, परसों; null if not said.',
  'workerId: only when one registered worker from the list did all of it alone. otherWorker: the name, when one person not in the list did it. Otherwise both null.',
  'note: anything said that does not fit the form (problems, things seen), short, in the words used; null if nothing.',
  'Only use ids from the lists. Leave out a line whose work type you cannot tell. Never guess numbers.',
].join('\n');

const NULLABLE_NUMBER = { anyOf: [{ type: 'number' }, { type: 'null' }] };
const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] };

const SCHEMA = {
  type: 'object',
  properties: {
    date: NULLABLE_STRING,
    workerId: NULLABLE_STRING,
    otherWorker: NULLABLE_STRING,
    note: NULLABLE_STRING,
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: { activityTypeId: { type: 'string' }, zoneId: NULLABLE_STRING, workerCount: NULLABLE_NUMBER, hoursEach: NULLABLE_NUMBER },
        required: ['activityTypeId', 'zoneId', 'workerCount', 'hoursEach'],
        additionalProperties: false,
      },
    },
  },
  required: ['date', 'workerId', 'otherWorker', 'note', 'lines'],
  additionalProperties: false,
};

/** One short line per choice: every word is paid for on every request. */
function list(title: string, items: Choice[]): string {
  const rows = items.map((c) => [c.id, c.name, c.localName].filter(Boolean).join(' | '));
  return `${title}:\n${rows.join('\n') || '(none)'}`;
}

export function tellWorkRequest(model: string, text: string, today: string, choices: WorkChoices): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          list('Work types (id | name | local name)', choices.types),
          list('Fields (id | name)', choices.zones),
          list('Workers (id | name)', choices.workers),
          `Today: ${today}`,
          `What was said:\n${text}`,
        ].join('\n\n'),
      },
    ],
  };
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function inList(v: unknown, items: Choice[]): string | null {
  const s = str(v);
  return s && items.some((c) => c.id === s) ? s : null;
}

/** A day from the last `MAX_DAYS_BACK` days up to today, else null. */
function day(v: unknown, today: string): string | null {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  return Number.isFinite(t) && t <= now && t >= now - MAX_DAYS_BACK * DAY ? s : null;
}

function line(v: unknown, choices: WorkChoices): WorkLineRead | null {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const activityTypeId = inList(o.activityTypeId, choices.types);
  if (!activityTypeId) return null;
  const n = typeof o.workerCount === 'number' && Number.isFinite(o.workerCount) ? Math.round(o.workerCount) : 1;
  const h = typeof o.hoursEach === 'number' && Number.isFinite(o.hoursEach) ? Math.round(o.hoursEach * 2) / 2 : NaN;
  return {
    activityTypeId,
    zoneId: inList(o.zoneId, choices.zones),
    workerCount: Math.min(MAX_WORKERS, Math.max(1, n)),
    // Not said: the form's usual (2 h), like a fresh form.
    hoursEach: Number.isNaN(h) ? 2 : Math.min(MAX_HOURS, Math.max(MIN_HOURS, h)),
  };
}

/** Keep only what fits the form: ids from the lists, numbers in the steppers' range, a recent day. */
export function toWorkRead(v: unknown, choices: WorkChoices, today: string): WorkRead {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const lines = (Array.isArray(o.lines) ? o.lines : [])
    .map((l) => line(l, choices))
    .filter((l): l is WorkLineRead => l !== null)
    .slice(0, MAX_LINES);
  const workerId = inList(o.workerId, choices.workers);
  return {
    date: day(o.date, today),
    workerId,
    otherWorker: workerId ? null : (str(o.otherWorker)?.slice(0, MAX_OTHER) ?? null),
    lines,
    note: str(o.note)?.slice(0, MAX_NOTE) ?? null,
  };
}
