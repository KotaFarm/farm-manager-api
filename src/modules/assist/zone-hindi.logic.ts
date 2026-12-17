import type Anthropic from '@anthropic-ai/sdk';
import { costUsd, lean } from '../farm-health/farm-health.logic';

/*
 * Pure pieces of "Hindi names for zones" (fields, beds, forests…): the
 * zones' English names go to Claude, which answers the short Hindi name a
 * farm worker in Rajasthan would say (Okra Field → भिंडी खेत). Only zone
 * names are sent, never people. No I/O here.
 */

/** Same length as the zone DTO's localName. */
export const MAX_ZONE_LOCAL_NAME = 80;

/** Most zone names in one request (the farm's whole list fits). */
export const MAX_ZONE_NAMES = 60;

/** Answer length: a short name for each zone asked. */
export function zoneHindiMaxTokens(count: number): number {
  return 100 + 40 * count;
}

/** Reserved before the call: short instructions and the names. */
export function zoneHindiEstimateUsd(model: string, count = 1): number {
  return costUsd(model, { input_tokens: 500 + 20 * count, output_tokens: zoneHindiMaxTokens(count) }, false);
}

const SYSTEM = [
  'You name the parts of a small farm in Rajasthan, India, in Hindi (Devanagari) for farm workers who read little English.',
  'For each English zone name, answer the short, everyday Hindi name the workers would say, keeping crop and place words (e.g. Okra Field → भिंडी खेत, Vegetable Beds → सब्ज़ी क्यारी, Native Forest → देसी जंगल, House Area → घर के पास, Shade net → शेड नेट).',
  'Keep it under 4 words. Answer in the same order, one name per zone.',
].join('\n');

const SCHEMA = {
  type: 'object',
  properties: { names: { type: 'array', items: { type: 'string' } } },
  required: ['names'],
  additionalProperties: false,
};

export function zoneHindiRequest(model: string, names: string[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: zoneHindiMaxTokens(names.length),
    ...lean(model),
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: names.map((n, i) => `${i + 1}. ${n}`).join('\n') }],
  };
}

/** One Hindi name per zone asked, in order: null for anything not Devanagari, too long or missing. */
export function toZoneHindi(v: unknown, names: string[]): (string | null)[] {
  const list = v && typeof v === 'object' && Array.isArray((v as { names?: unknown }).names) ? ((v as { names: unknown[] }).names) : [];
  return names.map((_, i) => {
    const x = list[i];
    if (typeof x !== 'string') return null;
    const t = x.trim().replace(/\s+/g, ' ');
    return t && t.length <= MAX_ZONE_LOCAL_NAME && /[ऀ-ॿ]/.test(t) ? t : null;
  });
}
