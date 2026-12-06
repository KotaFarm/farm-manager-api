import { formatKg } from './harvest';
import type { HarvestPhotoRead } from './types';

/** What "photo fills the form" says after reading: what it filled in, or what is left to do. */
export function photoReadNote(read: HarvestPhotoRead, cropName: string | null): { tone: 'info' | 'warn'; text: string } {
  const filled = [cropName, read.kg !== null ? formatKg(read.kg) : null].filter(Boolean).join(', ');
  if (!filled) return { tone: 'warn', text: 'Couldn’t read the scale or the crop. Fill them in.' };
  const left = read.kg === null ? ' Type the weight.' : !cropName ? ' Pick the crop.' : '';
  return { tone: 'info', text: `From the photo: ${filled}. Check it before saving.${left}` };
}
