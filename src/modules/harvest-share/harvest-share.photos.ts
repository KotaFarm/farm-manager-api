import type Anthropic from '@anthropic-ai/sdk';
import { costUsd } from '../farm-health/farm-health.logic';
import { MONTHS } from './harvest-share.logic';

/*
 * Photos on the shareable harvest report (Gagan, Dec 2026: "pick some of
 * the best pictures… but I don't want bad pictures", optional). The API
 * offers Claude a few small copies (400 px tiles) of the range's harvest
 * photos, a few per crop, and Claude Haiku picks at most `MAX_PICKS` that
 * look good to share, or none. Only those are drawn on the card.
 */

/** Photos drawn on the card at most. */
export const MAX_PICKS = 3;
/** Photos Claude is shown at most (400 px tiles, ~300 tokens each). */
export const MAX_CANDIDATES = 12;
/** From any one crop at most, so a busy crop can't fill the choice. */
const PER_CROP = 3;
const MAX_TOKENS = 800;

/** The model that picks: Haiku, cheap and good enough to tell a clear photo from a blurry one. */
export function photoModel(): string {
  return process.env.HARVEST_SHARE_PHOTO_MODEL || 'claude-haiku-5-5';
}

export interface PhotoRow {
  id: bigint;
  url: string;
  harvest: { id: bigint; harvestDate: Date; crop: { name: string } | null };
}

export interface Candidate {
  url: string;
  /** "Okra · 12 Dec", shown under the photo on the card. */
  caption: string;
  crop: string;
}

/** "12 Dec". */
function shortDay(d: Date): string {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * The photos offered to Claude: newest first within each crop, one per
 * harvest before a second from the same harvest, at most `PER_CROP` a crop,
 * taken in turns from the crops in `cropOrder` (most kilograms first), at
 * most `MAX_CANDIDATES`.
 */
export function pickCandidates(rows: PhotoRow[], cropOrder: string[]): Candidate[] {
  const byCrop = new Map<string, PhotoRow[]>();
  for (const r of rows) {
    const crop = r.harvest.crop?.name ?? 'Harvest';
    byCrop.set(crop, [...(byCrop.get(crop) ?? []), r]);
  }
  const lists = [...byCrop.entries()]
    .sort(([a], [b]) => rank(cropOrder, a) - rank(cropOrder, b))
    .map(([crop, list]) => {
      const seen = new Set<bigint>();
      const firsts: PhotoRow[] = [];
      const rest: PhotoRow[] = [];
      for (const r of [...list].sort((x, y) => y.harvest.harvestDate.getTime() - x.harvest.harvestDate.getTime())) {
        (seen.has(r.harvest.id) ? rest : firsts).push(r);
        seen.add(r.harvest.id);
      }
      return { crop, photos: [...firsts, ...rest].slice(0, PER_CROP) };
    });
  const out: Candidate[] = [];
  for (let turn = 0; turn < PER_CROP && out.length < MAX_CANDIDATES; turn += 1) {
    for (const { crop, photos } of lists) {
      const p = photos[turn];
      if (p && out.length < MAX_CANDIDATES) out.push({ url: p.url, crop, caption: `${crop} · ${shortDay(p.harvest.harvestDate)}` });
    }
  }
  return out;
}

function rank(order: string[], crop: string): number {
  const i = order.indexOf(crop);
  return i < 0 ? order.length : i;
}

const SYSTEM = [
  "You choose photos for a farm's harvest report that the farm will share with customers.",
  `Pick at most ${MAX_PICKS} photos, best first, that look good to share: the produce clearly visible, in focus, well lit, fresh and appealing.`,
  "Leave out photos that are blurry, dark, cluttered or badly cropped; photos that are mostly a weighing scale's display, a bill or paper; photos where a person's face is the subject; and near-duplicates of a photo you picked.",
  'Prefer different crops when the photos are equally good.',
  'If no photo is good enough, pick none. Answer with the photo numbers only.',
].join(' ');

const SCHEMA = {
  type: 'object',
  properties: { best: { type: 'array', items: { type: 'integer' } } },
  required: ['best'],
  additionalProperties: false,
} as const;

/** The request: each photo's number and what it is, then the photo (a 400 px JPEG). */
export function pickRequest(model: string, photos: { caption: string; data: string }[]): Anthropic.MessageCreateParamsNonStreaming {
  const content: Anthropic.ContentBlockParam[] = [];
  photos.forEach((p, i) => {
    content.push({ type: 'text', text: `Photo ${i + 1}: ${p.caption}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: p.data } });
  });
  content.push({ type: 'text', text: `Which photos (1-${photos.length}) should go on the report?` });
  return {
    model,
    max_tokens: MAX_TOKENS,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content }],
  };
}

/** Claude's picks as indexes into the photos shown: real numbers only, no repeats, at most `MAX_PICKS`. */
export function toPicks(answer: unknown, shown: number): number[] {
  const best = answer && typeof answer === 'object' ? (answer as { best?: unknown }).best : undefined;
  const out: number[] = [];
  for (const n of Array.isArray(best) ? best : []) {
    if (Number.isInteger(n) && n >= 1 && n <= shown && !out.includes(n - 1)) out.push(n - 1);
  }
  return out.slice(0, MAX_PICKS);
}

/** Reserved before the pick: 12 tiles (~300 tokens each) and instructions in, up to `MAX_TOKENS` out. */
export function pickEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: MAX_CANDIDATES * 320 + 500, output_tokens: MAX_TOKENS }, false);
}
