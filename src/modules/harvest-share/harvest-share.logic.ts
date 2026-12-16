import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';
import type { HarvestMonths, MonthGroupRow } from '../harvests/harvest-months.logic';
import { round2 } from '../harvests/harvest.view';

/*
 * Shareable harvest report (Gagan, Dec 2026: "share a report of selected
 * duration for harvest… beautiful… use AI… cap on 10 reports per week").
 * Pure pieces: the facts of a date range, what Claude is asked, how its
 * answer is read, and the plain words used when Claude is off. Numbers on
 * the card always come from these facts, never from Claude.
 */

/** Reports a farm may make per week (Monday to Sunday, India time). */
export const DEFAULT_PER_WEEK = 10;
/** Longest range a report covers. */
export const MAX_RANGE_DAYS = 366;
/** `assist_calls.kind` of a report; a report that failed after Claude answered keeps its cost under `FAILED_KIND`, outside the weekly count. */
export const REPORT_KIND = 'harvest-report';
export const FAILED_KIND = 'harvest-report-failed';

const DAY = 86_400_000;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `HARVEST_SHARE_PER_WEEK`, default 10; 0 turns reports off. */
export function perWeek(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.HARVEST_SHARE_PER_WEEK);
  return env.HARVEST_SHARE_PER_WEEK && Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_PER_WEEK;
}

/** Days from `from` to `to`, both counted. */
export function rangeDays(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
}

/** The same number of days just before `from`. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const days = rangeDays(from, to);
  const start = Date.parse(from);
  return { from: new Date(start - days * DAY).toISOString().slice(0, 10), to: new Date(start - DAY).toISOString().slice(0, 10) };
}

/** Every `YYYY-MM` from `from`'s month to `to`'s. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym >= end) return out;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
}

/** "1 Oct – 15 Dec 2026", "20 Dec 2025 – 15 Jan 2026", "15 Dec 2026". */
export function rangeLabel(from: string, to: string): string {
  const part = (d: string, year: boolean) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}${year ? ` ${d.slice(0, 4)}` : ''}`;
  if (from === to) return part(to, true);
  return `${part(from, from.slice(0, 4) !== to.slice(0, 4))} – ${part(to, true)}`;
}

/** "412.5 kg", "1,234 kg" (Indian grouping), "0.4 kg". */
export function kgLabel(kg: number): string {
  const n = kg >= 100 ? Math.round(kg) : Math.round(kg * 10) / 10;
  return `${n.toLocaleString('en-IN')} kg`;
}

export interface ShareCrop {
  name: string;
  localName: string | null;
  weightKg: number;
  count: number;
  /** Share of the range's kilograms, 0–1. */
  share: number;
  /** The crop's best months of all time (1-12) fall inside the range. */
  inSeason: boolean;
}

export interface ShareFacts {
  farm: string;
  from: string;
  to: string;
  days: number;
  weightKg: number;
  count: number;
  /** Kilograms in the same number of days before; null when records don't reach that far back. */
  previousKg: number | null;
  /** Every crop harvested in the range, most kilograms first. */
  crops: ShareCrop[];
  /** Every month the range touches (`YYYY-MM`), zero included. */
  months: { ym: string; weightKg: number }[];
}

/**
 * The range's facts from its crop × month rows (`monthGroups` with the
 * range as the filter), the previous period's kilograms and the all-time
 * best months.
 */
export function toShareFacts(
  input: { farm: string; from: string; to: string; rows: MonthGroupRow[]; previousKg: number; allTime: HarvestMonths },
): ShareFacts {
  const { from, to, rows, allTime } = input;
  const months = monthsBetween(from, to).map((ym) => ({ ym, weightKg: 0 }));
  const crops = new Map<string, ShareCrop>();
  let weightKg = 0;
  let count = 0;
  for (const r of rows) {
    const kg = Number(r.weightKg);
    const ym = `${Number(r.year)}-${String(Number(r.month)).padStart(2, '0')}`;
    weightKg += kg;
    count += Number(r.count);
    const month = months.find((m) => m.ym === ym);
    if (month) month.weightKg += kg;
    const crop = crops.get(r.cropId) ?? { name: r.name, localName: r.localName, weightKg: 0, count: 0, share: 0, inSeason: false };
    crop.weightKg += kg;
    crop.count += Number(r.count);
    crops.set(r.cropId, crop);
  }
  const inRange = new Set(months.map((m) => Number(m.ym.slice(5, 7))));
  const best = new Map(allTime.crops.map((c) => [c.cropId, c.best]));
  const prev = previousRange(from, to);
  // Compare only when records go back to the start of the previous period.
  const comparable = allTime.since !== null && allTime.since <= prev.from.slice(0, 7);
  return {
    farm: input.farm,
    from,
    to,
    days: rangeDays(from, to),
    weightKg: round2(weightKg),
    count,
    previousKg: comparable ? round2(input.previousKg) : null,
    crops: [...crops.entries()]
      .map(([id, c]) => ({
        ...c,
        weightKg: round2(c.weightKg),
        share: weightKg > 0 ? c.weightKg / weightKg : 0,
        inSeason: (best.get(id) ?? []).some((m) => inRange.has(m)),
      }))
      .sort((a, b) => b.weightKg - a.weightKg || a.name.localeCompare(b.name)),
    months: months.map((m) => ({ ym: m.ym, weightKg: round2(m.weightKg) })),
  };
}

/** Percent change on the previous period, rounded; null when there is nothing to compare. */
export function changePct(f: Pick<ShareFacts, 'weightKg' | 'previousKg'>): number | null {
  if (f.previousKg === null || f.previousKg <= 0) return null;
  return Math.round(((f.weightKg - f.previousKg) / f.previousKg) * 100);
}

/** The words on the card besides the numbers. */
export interface Story {
  /** Short title on the green band, e.g. "Winter harvest". */
  title: string;
  /** One sentence under the total. */
  headline: string;
  /** Two or three short facts. */
  highlights: string[];
}

export const LIMITS = { title: 32, headline: 90, highlight: 80 } as const;

/** Words for the card without Claude: always true to the facts. */
export function plainStory(f: ShareFacts): Story {
  const top = f.crops[0];
  const highlights: string[] = [];
  if (top) highlights.push(`${top.name} led with ${kgLabel(top.weightKg)} (${Math.round(top.share * 100)}% of the harvest)`);
  const change = changePct(f);
  if (change !== null && change !== 0) highlights.push(`${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)}% on the ${f.days} days before`);
  const peak = f.months.length > 1 ? [...f.months].sort((a, b) => b.weightKg - a.weightKg)[0] : null;
  if (peak && peak.weightKg > 0) highlights.push(`Busiest month: ${MONTHS[Number(peak.ym.slice(5, 7)) - 1]}, ${kgLabel(peak.weightKg)}`);
  const seasonal = f.crops.filter((c) => c.inSeason).slice(0, 3).map((c) => c.name);
  if (highlights.length < 3 && seasonal.length) highlights.push(`In season: ${seasonal.join(', ')}`);
  return {
    title: 'Harvest report',
    headline: `${kgLabel(f.weightKg)} of fresh produce from ${f.crops.length} crop${f.crops.length === 1 ? '' : 's'}`,
    highlights: highlights.slice(0, 3),
  };
}

const SYSTEM = [
  'You write the words of a shareable harvest report card for a small natural farm in India. Customers, friends and family will see it.',
  'Use only the facts given. Never invent a number, crop or reason; any number you write must appear in the facts (you may round it).',
  'Warm, proud and plain English. No emojis, hashtags, exclamation marks, or names of people.',
  `title: at most ${LIMITS.title} characters, names the season or period (e.g. "Winter harvest", "Monsoon pickings").`,
  `headline: one sentence, at most ${LIMITS.headline} characters, the main story of this period.`,
  `highlights: 2 or 3, each at most ${LIMITS.highlight} characters: the leading crops, crops in their best season, the change on the previous period, the busiest month. Don't repeat the headline.`,
].join('\n');

const SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    headline: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'headline', 'highlights'],
  additionalProperties: false,
};

const MAX_TOKENS = 400;

/** Reserved before the call: the facts are short (~1,500 tokens with up to 40 crops). */
export function storyEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 2_000, output_tokens: MAX_TOKENS }, false);
}

/** The facts as short lines: no ids, no people, nothing but the farm's name and its harvests. */
export function factsText(f: ShareFacts): string {
  const change = changePct(f);
  const lines = [
    `Farm: ${f.farm}`,
    `Period: ${rangeLabel(f.from, f.to)} (${f.days} days)`,
    `Total: ${kgLabel(f.weightKg)} in ${f.count} harvests of ${f.crops.length} crops`,
    f.previousKg === null ? 'Previous period: no records' : `Previous ${f.days} days: ${kgLabel(f.previousKg)}${change === null ? '' : ` (change ${change > 0 ? '+' : ''}${change}%)`}`,
    'Crops (name | Hindi | kg | share | in its best season):',
    ...f.crops.slice(0, 40).map((c) => [c.name, c.localName ?? '-', kgLabel(c.weightKg), `${Math.round(c.share * 100)}%`, c.inSeason ? 'yes' : 'no'].join(' | ')),
  ];
  if (f.months.length > 1) lines.push(`By month: ${f.months.map((m) => `${MONTHS[Number(m.ym.slice(5, 7)) - 1]} ${m.ym.slice(0, 4)} ${kgLabel(m.weightKg)}`).join(', ')}`);
  return lines.join('\n');
}

export function storyRequest(model: string, f: ShareFacts): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: factsText(f) }],
  };
}

function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

/** Claude's words, each checked; anything missing or too long is replaced by the plain one. */
export function toStory(answer: unknown, f: ShareFacts): { story: Story; ai: boolean } {
  const plain = plainStory(f);
  const a = (answer && typeof answer === 'object' ? answer : {}) as Record<string, unknown>;
  const highlights = (Array.isArray(a.highlights) ? a.highlights : []).map((h) => clean(h, LIMITS.highlight)).filter((h): h is string => !!h).slice(0, 3);
  const title = clean(a.title, LIMITS.title);
  const headline = clean(a.headline, LIMITS.headline);
  const ai = !!(title || headline || highlights.length);
  return {
    story: { title: title ?? plain.title, headline: headline ?? plain.headline, highlights: highlights.length >= 2 ? highlights : plain.highlights },
    ai,
  };
}
