import type Anthropic from '@anthropic-ai/sdk';

/*
 * Pure pieces of the weekly farm health report: weeks, prices, what is sent
 * to Claude and how its answers are read. No I/O here.
 */

const DAY = 86_400_000;
/** Farm days are India days (UTC+5:30). */
const IST_MS = 330 * 60_000;

/** Today's date in India, as a UTC-midnight Date (like @db.Date columns). */
export function istDay(now: number): Date {
  return new Date(Math.floor((now + IST_MS) / DAY) * DAY);
}

/** Monday of the week `day` is in. */
export function weekStartOf(day: Date): Date {
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(day.getTime() - dow * DAY);
}

export function addDays(day: Date, n: number): Date {
  return new Date(day.getTime() + n * DAY);
}

/** First day of `day`'s month. */
export function monthStartOf(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ── Prices (USD per million tokens, list prices; batches cost half) ──

const PRICES: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-5-5': { input: 4, output: 20 },
};
/** An unknown model is priced like the dearest one above, so the cap still holds. */
const UNKNOWN_PRICE = { input: 4, output: 20 };

export function costUsd(model: string, usage: { input_tokens: number; output_tokens: number }, batch: boolean): number {
  const p = PRICES[model] ?? UNKNOWN_PRICE;
  const usd = (usage.input_tokens * p.input + usage.output_tokens * p.output) / 1_000_000;
  return batch ? usd / 2 : usd;
}

/**
 * What one photo is reserved at before its answer is in: a 1024 px photo is
 * ~1,050 tokens, plus ~350 of instructions and context, and up to 400 out.
 * Rounded up, so the monthly cap is never passed.
 */
export function photoEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 1_600, output_tokens: 400 }, true);
}

/** A weekly summary: up to ~8,000 tokens of notes in, up to 2,500 out. */
export function reportEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 8_000, output_tokens: 2_500 }, false);
}

// ── One photo ──

/** Facts sent with a photo (short: every word costs on every photo). */
export interface PhotoContext {
  date: string;
  /** e.g. "Harvest: Guava", "Work: Weeding", "Tree check: S-001 Neem" */
  what: string;
  where: string | null;
  note: string | null;
  /** Harvests: the weight typed in. */
  loggedKg: number | null;
}

/** What Claude saw in one photo. */
export interface PhotoNoteBody {
  useful: boolean;
  health: number | null;
  issues: string[];
  soil: string | null;
  scaleKg: number | null;
  summary: string;
}

const PHOTO_SYSTEM = [
  'You look at one photo from a natural farm in India (no chemicals) for the owner\'s weekly report.',
  'Say only what the photo shows. Keep every text short and plain.',
  'health: 1 (very poor) to 5 (very healthy) for the plants shown, null if no plants.',
  'issues: at most 3, e.g. "leaf yellowing", "fruit borer holes", "gaps in row", "white salt crust".',
  'soil: moisture, crust, mulch or weeds if visible, else null.',
  'scaleKg: the number on a weighing scale if one is readable, else null.',
  'summary: one sentence, at most 20 words.',
  'useful: false if the photo shows nothing about plants, soil or harvest.',
].join('\n');

const NULLABLE_NUMBER = { anyOf: [{ type: 'number' }, { type: 'null' }] };
const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] };

const PHOTO_SCHEMA = {
  type: 'object',
  properties: {
    useful: { type: 'boolean' },
    health: NULLABLE_NUMBER,
    issues: { type: 'array', items: { type: 'string' } },
    soil: NULLABLE_STRING,
    scaleKg: NULLABLE_NUMBER,
    summary: { type: 'string' },
  },
  required: ['useful', 'health', 'issues', 'soil', 'scaleKg', 'summary'],
  additionalProperties: false,
};

/**
 * Lowest-cost settings for a model: no extended thinking where the model
 * allows it off (Sonnet 5.5), low effort everywhere.
 */
export function lean(model: string): Pick<Anthropic.MessageCreateParamsNonStreaming, 'thinking' | 'output_config'> {
  return model === 'claude-sonnet-5-5' ? { thinking: { type: 'between_tools' } } : {};
}

export function photoRequest(model: string, imageUrl: string, ctx: PhotoContext): Anthropic.MessageCreateParamsNonStreaming {
  const facts = [
    `Date: ${ctx.date}`,
    ctx.what,
    ctx.where ? `Where: ${ctx.where}` : null,
    ctx.loggedKg !== null ? `Weight typed in: ${ctx.loggedKg} kg` : null,
    ctx.note ? `Worker's note: ${ctx.note}` : null,
  ].filter(Boolean);
  return {
    model,
    max_tokens: 400,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: PHOTO_SCHEMA } },
    system: PHOTO_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'url', url: imageUrl } },
          { type: 'text', text: facts.join('\n') },
        ],
      },
    ],
  };
}

/** The JSON text of a finished answer, or null when there is none (refused, cut off). */
export function answerJson(msg: Pick<Anthropic.Message, 'content' | 'stop_reason'>): unknown {
  if (msg.stop_reason !== 'end_turn') return null;
  const text = msg.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Keep only the shape we asked for; anything else becomes null. */
export function toPhotoNote(v: unknown): PhotoNoteBody | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.useful !== 'boolean' || typeof o.summary !== 'string') return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const health = n(o.health);
  return {
    useful: o.useful,
    health: health === null ? null : Math.min(5, Math.max(1, Math.round(health))),
    issues: Array.isArray(o.issues) ? o.issues.filter((x): x is string => typeof x === 'string').slice(0, 3) : [],
    soil: typeof o.soil === 'string' ? o.soil : null,
    scaleKg: n(o.scaleKg),
    summary: o.summary,
  };
}

// ── The weekly report ──

export const VERDICTS = ['improving', 'steady', 'attention', 'new'] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface ReportGroupIn {
  key: string;
  label: string;
  notes: (PhotoNoteBody & PhotoContext)[];
  /** Last week's verdict and summary for this group, to say what changed. */
  before: { verdict: string; summary: string } | null;
}

export interface ReportBody {
  overall: string;
  groups: { key: string; label: string; verdict: Verdict; summary: string; checks: string[] }[];
}

const REPORT_SYSTEM = [
  'You write the weekly health report for the owner of a natural farm in India.',
  'Use only the photo notes given; never guess what the photos did not show.',
  'Plain, simple English. Short sentences.',
  'overall: 2-3 sentences on how the farm is doing this week.',
  'For each group: verdict "improving", "steady" or "attention" compared with last week ("new" when there is no last week);',
  'summary: one or two sentences; checks: up to 3 short things to look at in the field this week (may be empty).',
  'Soil: photos cannot show nutrients or pH; only mention what was seen (moisture, crust, mulch, weeds).',
].join('\n');

const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    overall: { type: 'string' },
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          verdict: { type: 'string', enum: [...VERDICTS] },
          summary: { type: 'string' },
          checks: { type: 'array', items: { type: 'string' } },
        },
        required: ['key', 'verdict', 'summary', 'checks'],
        additionalProperties: false,
      },
    },
  },
  required: ['overall', 'groups'],
  additionalProperties: false,
};

export function reportRequest(model: string, weekStart: string, groups: ReportGroupIn[]): Anthropic.MessageCreateParamsNonStreaming {
  // Compact JSON: notes without repeated or empty fields.
  const input = groups.map((g) => ({
    key: g.key,
    label: g.label,
    lastWeek: g.before,
    notes: g.notes.map((n) => ({
      date: n.date,
      what: n.what,
      health: n.health,
      issues: n.issues.length ? n.issues : undefined,
      soil: n.soil ?? undefined,
      seen: n.summary,
    })),
  }));
  return {
    model,
    max_tokens: 2_500,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: REPORT_SCHEMA } },
    system: REPORT_SYSTEM,
    messages: [{ role: 'user', content: `Week starting ${weekStart}.\n${JSON.stringify(input)}` }],
  };
}

/** Keep the groups we sent, in our order and with our labels. */
export function toReport(v: unknown, groups: ReportGroupIn[]): ReportBody | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.overall !== 'string' || !Array.isArray(o.groups)) return null;
  const byKey = new Map<string, Record<string, unknown>>();
  for (const g of o.groups) {
    if (g && typeof g === 'object' && typeof (g as Record<string, unknown>).key === 'string') {
      byKey.set((g as Record<string, string>).key, g as Record<string, unknown>);
    }
  }
  return {
    overall: o.overall,
    groups: groups.map((g) => {
      const a = byKey.get(g.key) ?? {};
      const verdict = VERDICTS.includes(a.verdict as Verdict) ? (a.verdict as Verdict) : g.before ? 'steady' : 'new';
      return {
        key: g.key,
        label: g.label,
        verdict,
        summary: typeof a.summary === 'string' ? a.summary : '',
        checks: Array.isArray(a.checks) ? a.checks.filter((x): x is string => typeof x === 'string').slice(0, 3) : [],
      };
    }),
  };
}

/**
 * Harvests where the scale in the photo and the weight typed in differ by
 * more than 5% and 50 g. Worked out here, not by Claude: no tokens.
 */
export function scaleMismatches(notes: (PhotoNoteBody & PhotoContext)[]): string[] {
  const out: string[] = [];
  for (const n of notes) {
    if (n.scaleKg === null || n.loggedKg === null) continue;
    const diff = Math.abs(n.scaleKg - n.loggedKg);
    if (diff > 0.05 && diff > 0.05 * n.loggedKg) {
      out.push(`${n.date} ${n.what}: scale shows ${n.scaleKg} kg, ${n.loggedKg} kg was typed in`);
    }
  }
  return out;
}
