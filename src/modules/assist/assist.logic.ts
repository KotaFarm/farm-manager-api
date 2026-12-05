import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';

/*
 * Pure pieces of "harvest photo → form": what is sent to Claude and how its
 * answer is read. No I/O here.
 */

/** A crop Claude may pick from (the farm's active, non-tree crops). */
export interface CropChoice {
  id: string;
  name: string;
  localName: string | null;
}

/** What the form gets back: either may be null when the photo doesn't show it. */
export interface HarvestPhotoRead {
  kg: number | null;
  cropId: string | null;
}

/** Most the harvest form takes (same as the harvest DTO). */
export const MAX_KG = 100_000;

/** Answer length: two short fields. */
const MAX_TOKENS = 200;

/**
 * Reserved before the call: a 1024 px photo is ~1,100 tokens, plus the
 * instructions and up to ~150 crops; rounded up so the monthly cap holds.
 */
export function harvestPhotoEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 3_000, output_tokens: MAX_TOKENS }, false);
}

const SYSTEM = [
  'A farm manager in India took a photo of a harvest on a weighing scale. Fill in the harvest form from it.',
  'kg: the weight the scale shows, in kilograms. Grams (g) → divide by 1000. null if no scale reading is clear enough to be sure of every digit.',
  'cropId: the id of the crop on the scale, from the list. Only when you can tell; null if unsure or not in the list.',
  'Never guess a digit.',
].join('\n');

const NULLABLE_NUMBER = { anyOf: [{ type: 'number' }, { type: 'null' }] };
const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] };

const SCHEMA = {
  type: 'object',
  properties: { kg: NULLABLE_NUMBER, cropId: NULLABLE_STRING },
  required: ['kg', 'cropId'],
  additionalProperties: false,
};

/** Media types the phone sends (it shrinks photos to JPEG; the web may send others). */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

export function harvestPhotoRequest(
  model: string,
  image: { data: string; mediaType: ImageType },
  crops: CropChoice[],
): Anthropic.MessageCreateParamsNonStreaming {
  // One short line per crop: every word is paid for on every photo.
  const list = crops.map((c) => [c.id, c.name, c.localName].filter(Boolean).join(' | ')).join('\n');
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
          { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
          { type: 'text', text: `Crops (id | name | local name):\n${list || '(none)'}` },
        ],
      },
    ],
  };
}

/** Keep only what fits the form: a sane weight (2 decimals) and a crop from the list. */
export function toHarvestPhotoRead(v: unknown, crops: CropChoice[]): HarvestPhotoRead {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const kg = typeof o.kg === 'number' && Number.isFinite(o.kg) && o.kg > 0 ? Math.round(o.kg * 100) / 100 : null;
  const cropId = typeof o.cropId === 'string' && crops.some((c) => c.id === (o.cropId as string).trim()) ? o.cropId.trim() : null;
  return { kg: kg !== null && kg > 0 && kg <= MAX_KG ? kg : null, cropId };
}
