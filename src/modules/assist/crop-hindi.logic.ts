import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';

/*
 * Pure pieces of "Hindi for a new crop": the crop's English name and public
 * description go to Claude, which answers the Hindi name a farm worker in
 * Rajasthan would say and the description in simple Hindi. Only crop words
 * are sent, never people. No I/O here.
 */

export interface CropHindiAsk {
  /** English name to put in Hindi, when its Hindi name is wanted. */
  name?: string;
  /** English description to put in Hindi, when wanted. */
  description?: string;
}

export interface CropHindi {
  localName: string | null;
  localDescription: string | null;
}

/** Same lengths as the crop DTO. */
export const MAX_LOCAL_NAME = 80;
export const MAX_LOCAL_DESCRIPTION = 300;

/** Answer length: a name and one line. */
const MAX_TOKENS = 300;

/** Reserved before the call: short instructions and two short strings. */
export function cropHindiEstimateUsd(model: string): number {
  return costUsd(model, { input_tokens: 600, output_tokens: MAX_TOKENS }, false);
}

const SYSTEM = [
  'You name crops in Hindi for a small farm in Rajasthan, India. The farm workers read Hindi (Devanagari).',
  'localName: the common Hindi name the workers would say for the crop (e.g. Okra → भिंडी, Bottle Gourd → लौकी), in Devanagari. Keep any variety words (e.g. "Desi", "Red") in Hindi too. null if not asked.',
  'localDescription: the description in short, simple Hindi (Devanagari), same meaning. null if not asked.',
].join('\n');

const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] };
const SCHEMA = {
  type: 'object',
  properties: { localName: NULLABLE_STRING, localDescription: NULLABLE_STRING },
  required: ['localName', 'localDescription'],
  additionalProperties: false,
};

export function cropHindiRequest(model: string, ask: CropHindiAsk): Anthropic.MessageCreateParamsNonStreaming {
  const lines = [ask.name ? `Crop name: ${ask.name}` : 'Crop name: (not asked)', ask.description ? `Description: ${ask.description}` : 'Description: (not asked)'];
  return {
    model,
    max_tokens: MAX_TOKENS,
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: lines.join('\n') }],
  };
}

/** Only Devanagari text that fits; anything that wasn't asked for is dropped. */
export function toCropHindi(v: unknown, ask: CropHindiAsk): CropHindi {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const clean = (x: unknown, max: number) => {
    if (typeof x !== 'string') return null;
    const t = x.trim().replace(/\s+/g, ' ');
    return t && t.length <= max && /[ऀ-ॿ]/.test(t) ? t : null;
  };
  return {
    localName: ask.name ? clean(o.localName, MAX_LOCAL_NAME) : null,
    localDescription: ask.description ? clean(o.localDescription, MAX_LOCAL_DESCRIPTION) : null,
  };
}
