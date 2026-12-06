import type Anthropic from '@anthropic-ai/sdk';
import { answerJson, costUsd, type PhotoContext, type PhotoNoteBody } from './farm-health.logic';

/*
 * Pure pieces of the farm review: an all-time look at the farm's records and
 * photo notes, written by Claude once a month (and once by hand), with one
 * short line per crop the app shows Owners and Managers. No I/O here.
 */

/** The figures sent to Claude: totals only, never names of people or customers. */
export interface ReviewStats {
  /** Where the farm is and how big (the farm profile; null when not filled in). */
  farm: { place: string | null; state: string | null; country: string | null; area: number | null; areaUnit: string | null };
  from: string | null;
  to: string | null;
  /** Per crop and month (YYYY-MM): harvested kg, pickings, grades. */
  harvests: { cropId: string; crop: string; month: string; kg: number; pickings: number; high: number; low: number }[];
  /** Per crop (null = no crop on the sale) and month: kg sold, rupees, sales, buyers. */
  sales: { cropId: string | null; crop: string | null; month: string; kg: number | null; inr: number; sales: number; buyers: number }[];
  plantings: { cropId: string; crop: string; field: string | null; sown: string; method: string | null; status: string | null; seedKg: number | null; saplings: number | null }[];
  /** Tagged trees per species, field and health. */
  trees: { cropId: string; crop: string; field: string | null; health: string | null; trees: number }[];
  /** Work entries per kind of work and month (what was done, not who or how long). */
  work: { type: string; month: string; entries: number }[];
  /** Soil and irrigation water test results (`kind` soil | water), one per sample, as the lab gave them. */
  soilTests: { kind: string; sample: string; field: string | null; testedOn: string | null; lab: string | null; values: unknown; units: string | null; report: string | null }[];
}

/** One group (crop, field or place) and month of photo notes, squeezed. */
export interface ReviewPhotoGroup {
  group: string;
  month: string;
  photos: number;
  avgHealth: number | null;
  issues: string[];
  seen: string[];
}

export const CROP_VERDICTS = ['grow more', 'keep', 'watch', 'drop', 'too early'] as const;
export type CropVerdict = (typeof CROP_VERDICTS)[number];

/** The farm's status lights, in this order (the app's Farm review screen). */
export const STATUS_AREAS = ['water', 'soil', 'crops', 'harvests', 'sales', 'trees', 'records'] as const;
export type StatusArea = (typeof STATUS_AREAS)[number];
export const STATUS_LEVELS = ['good', 'watch', 'risk'] as const;
export type StatusLevel = (typeof STATUS_LEVELS)[number];

export interface ReviewBody {
  headline: string;
  /** One light per area Claude could judge, in STATUS_AREAS order (older reviews have none). */
  status: { area: StatusArea; level: StatusLevel; line: string }[];
  sections: { title: string; summary: string; findings: string[] }[];
  /** The line the app shows on a crop (keyed by crop id). */
  crops: { cropId: string; name: string; verdict: CropVerdict; line: string; detail: string }[];
  fields: { name: string; line: string }[];
  recommendations: { title: string; why: string }[];
  nextSeason: { crop: string; when: string; where: string; why: string }[];
  dataGaps: string[];
}

/** Crops a review may give a line to: every crop in the records sent. */
export function cropIdsIn(stats: ReviewStats): Set<string> {
  const ids = new Set<string>();
  for (const rows of [stats.harvests, stats.sales, stats.plantings, stats.trees]) {
    for (const r of rows) if (r.cropId) ids.add(r.cropId);
  }
  return ids;
}

/** Photo notes grouped by place and month: counts, average health, the commonest issues and a few sightings. */
export function groupPhotoNotes(notes: { groupLabel: string; context: PhotoContext; note: PhotoNoteBody }[], seenPerGroup = 4): ReviewPhotoGroup[] {
  const groups = new Map<string, { group: string; month: string; health: number[]; issues: Map<string, number>; seen: string[]; photos: number }>();
  for (const n of notes) {
    if (!n.note.useful) continue;
    const month = n.context.date.slice(0, 7);
    const key = `${n.groupLabel}|${month}`;
    let g = groups.get(key);
    if (!g) {
      g = { group: n.groupLabel, month, health: [], issues: new Map(), seen: [], photos: 0 };
      groups.set(key, g);
    }
    g.photos += 1;
    if (n.note.health !== null) g.health.push(n.note.health);
    for (const i of n.note.issues) g.issues.set(i.toLowerCase(), (g.issues.get(i.toLowerCase()) ?? 0) + 1);
    if (g.seen.length < seenPerGroup) g.seen.push(`${n.context.date} ${n.context.what}: ${n.note.summary}`);
  }
  return [...groups.values()]
    .sort((a, b) => a.group.localeCompare(b.group) || a.month.localeCompare(b.month))
    .map((g) => ({
      group: g.group,
      month: g.month,
      photos: g.photos,
      avgHealth: g.health.length ? Math.round((g.health.reduce((s, h) => s + h, 0) / g.health.length) * 10) / 10 : null,
      issues: [...g.issues.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i, c]) => (c > 1 ? `${i} (${c})` : i)),
      seen: g.seen,
    }));
}

const REVIEW_SYSTEM = [
  'You write the farm review for the owner and managers of a small natural farm in India (no chemicals).',
  'The farm is young and still being built up: records start when tracking began, soil is being built and trees are young.',
  'Judge trends as an establishing farm: compare like with like, note progress, and do not treat low early yields or small sales as failure.',
  'Local conditions come only from "About the farm" (the owner\'s notes with public sources) and the farm profile (farm.place, farm.state).',
  'Do not assume a region\'s climate, soil or water from a state or city name: districts differ a lot. When advice depends on something not given (e.g. the farm\'s water source), say so.',
  'soilTests are lab results as the lab gave them: use the lab\'s units and optimum ranges (in report) when given, say when units are unclear, and never call a soil deficient or excessive beyond what the numbers show. Reports from different labs may disagree (different methods and units): say so rather than pick one silently.',
  'kind "water" rows are irrigation water tests: weigh water salinity (EC) against the soil\'s texture and the irrigation method given in About the farm (e.g. salt build-up under drip on heavy soil), and favour salt-tolerant choices when water EC is high.',
  'You get all the farm\'s records so far (harvests, sales, plantings, tagged trees, work done) and notes on its photos, grouped by crop or field and month.',
  'Use only what is given. Say plainly when there is too little data to judge, and never invent numbers.',
  'Write for someone reading on a phone: plain, simple English, short sentences, numbers with units (kg, ₹, months).',
  'Indian seasons matter: kharif (sown June-July), rabi (sown Oct-Nov), zaid / summer (Feb-May).',
  'headline: 2-3 sentences, the most important things.',
  'status: one light per area, for managers to see at a glance: water (irrigation water quality), soil (lab tests and soil care), crops (crop health in photos), harvests, sales, trees, records (how complete the records are). level: good, watch or risk. line: at most 60 characters, the reason with a number, e.g. "Salty: EC 2.94 dS/m on heavy clay". Leave out an area with nothing to judge it on.',
  'sections: in this order: "Crop health", "Harvests", "Sales and prices", "Plantings and trees"; each with a 1-2 sentence summary and 2-6 findings.',
  'crops: one entry for every crop given (use its cropId). line: at most 90 characters, the one thing to know, e.g. "Best month Feb · avg 4 kg a picking · ₹60/kg · sow again Jan". verdict: grow more, keep, watch, drop, or too early (little data). detail: 1-2 sentences.',
  'fields: one short line per field or place that has photo notes.',
  'recommendations: 3-6, most valuable first. nextSeason: what to plant, when and where, for the next 6 months.',
  'dataGaps: what to start recording to make next month\'s review better (at most 4).',
].join('\n');

const STR = { type: 'string' };
const STRS = { type: 'array', items: STR };
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const REVIEW_SCHEMA = obj({
  headline: STR,
  status: { type: 'array', items: obj({ area: { type: 'string', enum: [...STATUS_AREAS] }, level: { type: 'string', enum: [...STATUS_LEVELS] }, line: STR }) },
  sections: { type: 'array', items: obj({ title: STR, summary: STR, findings: STRS }) },
  crops: { type: 'array', items: obj({ cropId: STR, name: STR, verdict: { type: 'string', enum: [...CROP_VERDICTS] }, line: STR, detail: STR }) },
  fields: { type: 'array', items: obj({ name: STR, line: STR }) },
  recommendations: { type: 'array', items: obj({ title: STR, why: STR }) },
  nextSeason: { type: 'array', items: obj({ crop: STR, when: STR, where: STR, why: STR }) },
  dataGaps: STRS,
});

/** Output room for the review: thinking plus a few thousand words of JSON. */
export const REVIEW_MAX_TOKENS = 32_000;

export function reviewRequest(
  model: string,
  today: string,
  stats: ReviewStats,
  photos: ReviewPhotoGroup[],
  about: string | null = null,
): Anthropic.MessageCreateParamsNonStreaming {
  const aboutText = about ? `About the farm:\n${about}\n` : 'About the farm: no notes.\n';
  return {
    model,
    max_tokens: REVIEW_MAX_TOKENS,
    output_config: { effort: 'high', format: { type: 'json_schema', schema: REVIEW_SCHEMA } },
    system: REVIEW_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Today is ${today}.\n${aboutText}Records:\n${JSON.stringify(stats)}\nPhoto notes:\n${JSON.stringify(photos)}`,
      },
    ],
  };
}

/** What a review is reserved at: up to ~60,000 tokens in, all of max_tokens out (batch price). */
export function reviewEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 60_000, output_tokens: REVIEW_MAX_TOKENS }, true);
}

/** A crop line the app shows: one line, at most 120 characters. */
function oneLine(s: string, n = 120): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

const strs = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, n) : []);
const objs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Keep only the shape we asked for, and only crops we sent. Null when unreadable. */
export function toReview(msg: Pick<Anthropic.Message, 'content' | 'stop_reason'>, cropIds: Set<string>): ReviewBody | null {
  const v = answerJson(msg);
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.headline !== 'string') return null;
  const seen = new Set<string>();
  const lights = new Map<StatusArea, ReviewBody['status'][number]>();
  for (const l of objs(o.status)) {
    const area = l.area as StatusArea;
    if (STATUS_AREAS.includes(area) && STATUS_LEVELS.includes(l.level as StatusLevel) && !lights.has(area)) {
      lights.set(area, { area, level: l.level as StatusLevel, line: oneLine(str(l.line), 80) });
    }
  }
  return {
    headline: o.headline,
    status: STATUS_AREAS.filter((a) => lights.has(a)).map((a) => lights.get(a) as ReviewBody['status'][number]),
    sections: objs(o.sections).map((s) => ({ title: str(s.title), summary: str(s.summary), findings: strs(s.findings, 8) })),
    crops: objs(o.crops)
      .filter((c) => typeof c.cropId === 'string' && cropIds.has(c.cropId) && !seen.has(c.cropId) && seen.add(c.cropId))
      .map((c) => ({
        cropId: c.cropId as string,
        name: str(c.name),
        verdict: CROP_VERDICTS.includes(c.verdict as CropVerdict) ? (c.verdict as CropVerdict) : 'too early',
        line: oneLine(str(c.line)),
        detail: str(c.detail),
      })),
    fields: objs(o.fields).map((f) => ({ name: str(f.name), line: oneLine(str(f.line), 160) })),
    recommendations: objs(o.recommendations).map((r) => ({ title: str(r.title), why: str(r.why) })),
    nextSeason: objs(o.nextSeason).map((r) => ({ crop: str(r.crop), when: str(r.when), where: str(r.where), why: str(r.why) })),
    dataGaps: strs(o.dataGaps, 6),
  };
}
