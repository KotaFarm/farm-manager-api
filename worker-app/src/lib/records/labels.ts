import type { PlantingMethod, PlantingStatus, TreeHealth } from '../types';

/** English · Hindi labels for the record screens' fixed choices. */

export interface Choice<T extends string> {
  value: T;
  en: string;
  hi: string;
}

export const METHODS: Choice<PlantingMethod>[] = [
  { value: 'TRANSPLANT', en: 'Transplant', hi: 'रोपाई' },
  { value: 'NURSERY', en: 'Nursery', hi: 'नर्सरी' },
  { value: 'OWN_SEED', en: 'Own seed', hi: 'अपना बीज' },
  { value: 'PURCHASED_SEED', en: 'Bought seed', hi: 'खरीदा बीज' },
];

export const STATUSES: Choice<PlantingStatus>[] = [
  { value: 'GROWING', en: 'Growing', hi: 'बढ़ रही' },
  { value: 'FINISHED', en: 'Finished', hi: 'खत्म' },
];

export const HEALTH: Choice<TreeHealth>[] = [
  { value: 'HEALTHY', en: 'Healthy', hi: 'स्वस्थ' },
  { value: 'UNHEALTHY', en: 'Unhealthy', hi: 'बीमार' },
  { value: 'DEAD', en: 'Dead', hi: 'सूखा' },
];

/** Badge colours per tree health (text, background). */
export const HEALTH_TONE: Record<TreeHealth, { fg: string; bg: string }> = {
  HEALTHY: { fg: '#1E6A3A', bg: '#E3F0E6' },
  UNHEALTHY: { fg: '#6E4100', bg: '#FCEFD9' },
  DEAD: { fg: '#9B1C1C', bg: '#FDE8E8' },
};

export function label<T extends string>(choices: Choice<T>[], value: T | null | undefined): string | null {
  return choices.find((c) => c.value === value)?.en ?? null;
}
