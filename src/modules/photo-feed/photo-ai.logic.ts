import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';

/* Pure pieces of naming the crop in work photos: what Claude is asked and how its answer is read. */

/** Photos in one request: the crop list is then paid for once per eight. */
export const PHOTOS_PER_ASK = 8;
const MAX_TOKENS = 500;
/** Longest note sent with a photo. */
const NOTE_CHARS = 200;

export interface CropChoice {
  id: string;
  name: string;
  localName: string | null;
}

/** Facts sent with a photo: never who took it. */
export interface PhotoAsk {
  imageUrl: string;
  day: string;
  work: string | null;
  place: string | null;
  note: string | null;
}

const SYSTEM = [
  "You label photos from a natural farm in India so the owner can find them by crop.",
  "For each photo, give the id of the one crop from the list that the photo mainly shows: growing in the field, as seedlings or harvested.",
  'Use the date, work, place and note as hints, but the photo must show that crop.',
  'Give null when no crop is the subject (people, buildings, pipes, bare soil), when several crops matter equally, or when you are not sure. A wrong label is worse than none.',
].join(' ');

const SCHEMA = {
  type: 'object',
  properties: {
    photos: {
      type: 'array',
      items: {
        type: 'object',
        properties: { photo: { type: 'integer' }, cropId: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
        required: ['photo', 'cropId'],
        additionalProperties: false,
      },
    },
  },
  required: ['photos'],
  additionalProperties: false,
} as const;

export function photoLabelRequest(model: string, photos: PhotoAsk[], crops: CropChoice[]): Anthropic.MessageCreateParamsNonStreaming {
  const list = crops.map((c) => [c.id, c.name, c.localName].filter(Boolean).join(' | ')).join('\n');
  const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: `Crops (id | name | local name):\n${list}` }];
  photos.forEach((p, i) => {
    const note = p.note?.trim().slice(0, NOTE_CHARS);
    const facts = [p.day, p.work && `work: ${p.work}`, p.place && `place: ${p.place}`, note && `note: ${note}`].filter(Boolean).join('; ');
    content.push({ type: 'text', text: `Photo ${i + 1}: ${facts}` });
    content.push({ type: 'image', source: { type: 'url', url: p.imageUrl } });
  });
  return {
    model,
    max_tokens: MAX_TOKENS,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content }],
  };
}

/** Each photo's crop, in order: only ids from the list; anything else is null. */
export function toPhotoCrops(answer: unknown, shown: number, crops: CropChoice[]): (string | null)[] {
  const known = new Set(crops.map((c) => c.id));
  const out: (string | null)[] = Array.from({ length: shown }, () => null);
  const list = answer && typeof answer === 'object' ? (answer as { photos?: unknown }).photos : undefined;
  for (const p of Array.isArray(list) ? list : []) {
    const { photo, cropId } = (p ?? {}) as { photo?: unknown; cropId?: unknown };
    if (typeof cropId === 'string' && known.has(cropId) && Number.isInteger(photo) && (photo as number) >= 1 && (photo as number) <= shown) {
      out[(photo as number) - 1] = cropId;
    }
  }
  return out;
}

/** Checked against the budget before asking: a 1280 px photo is at most ~1,700 tokens, a crop line ~15. */
export function photoLabelEstimateUsd(model: string, photos: number, crops: number): number {
  return costUsd(model, { input_tokens: photos * 1_850 + crops * 15 + 500, output_tokens: MAX_TOKENS }, false);
}
